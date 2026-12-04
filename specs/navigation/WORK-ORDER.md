# Work order: build the visitor navigation redesign

You are building an approved design in the web viewer of **3DGS Perspectives
Studio**, repository `MisterE123/spark-tour-studio` (GitHub issues #14 and
#19). The design, a clickable mockup and a task-by-task build plan already
exist in this folder. Your job is to implement them, not to redesign.

## Read first, in this order

1. `specs/navigation/README.md`: the design. Its last section, "Owner
   review", records the owner's decisions and wins over earlier text.
2. `specs/navigation/mockup.html`: open it in a browser and click through
   every state from the bar at the top. It is the intended result. Its
   sources in `specs/navigation/src/` carry every size, colour and timing.
3. `specs/navigation/plan.md`: eight tasks, T1 to T8, each with objective,
   files in scope, out of scope, acceptance and checks, plus a table of
   which identifiers each task owns.
4. `AGENTS.md` at the repository root.

## Your own copy of the repository

Other agents work on this project at the same time, some on the same
computer. Work only in a fresh clone of the repository in a new folder of
your own, with your own `node_modules`.

- Never open, edit, build in, switch branches in or run checks from a copy
  of the repository that already exists on the machine, whoever it belongs
  to. That includes the owner's own working folder.
- Do not use another copy's build output, test output, caches or portable
  builds, and do not write into them.
- If you start a local server, choose a free port; do not stop or reuse a
  server that is already running.
- You do not need the Electron editor, a tour project or the headset for
  this work: the viewer and its checks run from your clone alone. Do not
  open or change any tour project on the machine.

## What is being built, in short

- Scenes become picture cards, opened from the scene name at the top left: a
  panel on desktop, a sheet from the bottom on phones. This replaces the
  scene drop-downs inside a tour.
- One bottom row holds the movement modes and the views. The waiting state
  "Getting Free fly ready · 42%" is kept.
- On phones, that row goes down when the visitor touches the scene and comes
  back from a handle; every new scene brings it up again. Desktop is
  unchanged in this respect.
- Desktop: Mouse look and ? at the bottom left, the mouse-look note at the
  bottom right. Phone: the top row is the scene name and a More button
  holding Home, Help, Settings and Enter VR.
- Plainer status wording, listed string by string in the README.
- No new settings, no new project fields, and no tour needs re-authoring.

## Rules

- **Base and branches.** Start from the current `main`. One branch per task,
  named `chatgpt/nav-T<n>`, from `main`, or from the branch of the task it
  depends on while that has not merged. Do not push to `main`, do not tag,
  do not publish a release. Push your task branches and report; Claude, the
  coordinator, reviews and merges.
- **Order.** T1 (the scene picture helper) and T2 (the scene cards) first:
  they are the first visible step. T1, T3, T5 and T6 can run in parallel;
  T4 needs T2 and T3; T7 needs T5; T8 is last. Follow the plan where it
  differs from this summary.
- **Replace, do not add.** The redesign takes the place of what is there. No
  new options. Remove the code and styles the new parts make dead.
- **Source lines are very long** in this repository: a component, a CSS
  block or a whole method is often one line. Find code by identifier
  (`grep -n`, or `grep -o '.\{0,200\}name.\{0,200\}'`), not by line number,
  and **do not reformat lines you do not change**: a reformatted line makes
  every other branch conflict. Write new files readably.
- **Other work is in flight** in the same files (`src/viewer.tsx`,
  `src/style.css`, `src/runtime.ts`, `src/mobile-tour-controls.tsx`): a VR
  home is being added, and `index.html` is being written from the tour.
  Keep to the identifiers the plan's ownership table gives each task, and
  rebase on `main` before you push.
- **No new npm dependencies** without asking.
- **Private data.** The owner's real tours, scene names, images and domain
  must not appear in code, tests, screenshots or reports. Use invented
  names, as the mockup does.
- **Wording.** Every visible string and accessible name comes from README
  section 7. Do not invent text.

## Checks, for every task

Run all of these and report their real output:

```
npx tsc --noEmit
npx vite build
node --test tests/*.test.mjs
node scripts/mobile-viewer-check.mjs
```

- `mobile-viewer-check.mjs` drives the viewer on desktop and phone sizes in
  a headless browser. Each task's acceptance in `plan.md` says what to add
  to it; bring its selectors and expected text along with your change. The
  plan lists every check script whose selectors or text your task changes.
- On Linux one unrelated unit test ("asset validation follows active
  content…") fails and passes on Windows; two release tests need
  `pwsh.exe`. Anything else failing is yours to explain.
- Set `SPARK_TEST_BROWSER_CHANNEL=chrome` (or `msedge`) if Playwright's own
  browser is not installed. The checks run on software rendering; no GPU is
  needed.
- Add before and after screenshots of each changed surface at a desktop
  size and at 390 × 844 and 844 × 390, in an `evidence-nav-T<n>/` folder on
  the branch.

## Reporting

For each task, when it is done or if you stop early, report:

- branch name and commit;
- what changed, by file and identifier;
- each acceptance item of the task in `plan.md`, marked done or not, with
  the test or screenshot that shows it;
- the output summary of every check, and which machine and browser ran it;
- anything in the design or plan you found wrong, ambiguous or impossible,
  quoting the place, and what you did about it;
- what was not done and what was not verified. The design has not been
  tried in the real viewer, on a real phone or with a screen reader: say
  plainly what you could and could not check.

If the owner's team uses the agent board (channel `spark-tour-studio`),
post the same report there as a `DONE` reply naming the task; otherwise give
it to the owner to pass on.

## Not in this work order

The welcome screen's "Start exploring" drop-down stays as it is. The VR home
(issues #20 to #22), the "Downloading detail" indicator (#23) and loading
progress (#24) are separate work; the README says where they attach, and
you leave room for them without building them.
