# VR home, stereo cards, loading that stays with the visitor: build plan

The design is `README.md` in this folder. Read it first, then
`current/code-map.md` for how VR works today. Nothing in the design has been
tried in a headset: T1 exists to put the smallest piece on a Quest and judge
it before anything else is built on its numbers.

- Every string: README section 9.
- Every size: README sections 5 to 7 (metres, degrees, mrad).
- The intended result, flattened to one eye: `mockup.html` and `shots/`.
- Decisions the owner has to make: README section 11. Until the owner answers, build
  to the recommended option; the tasks below say where a decision bites.

## Base

Branch `main` of `MisterE123/spark-tour-studio` at commit 4ce1b2b, version
1.26.0. Each task is a branch from `main`, or from the branch of the task it
depends on while that has not merged. This folder is on branch
`claude/design-vr-home`; merge or copy it first so the mockup is at hand.

## Tasks and who does them

Two engineers:

- **A** has a Quest 3 and a Windows PC with a real GPU.
- **B** works with software rendering and the emulated headset only.

| Task | What | Who | Needs | Judged on |
| --- | --- | --- | --- | --- |
| T1 | Enter VR on the welcome screen; gradient home; title panel | A | | emulated, then **Quest** |
| T2 | The room anchor rule, pure, with tests | B | | unit tests |
| T3 | #22, a bug today: the loading card anchored to the room, built once, turning to stay in front. Needs no home and can ship alone | A | T2 | emulated, then **Quest** |
| T3b | The waiting place (gradient while loading) and Cancel | A | T1, T3 | emulated, then **Quest** |
| T4 | The failure card | B | T3b | emulated |
| T5 | Scene cards, pages and layouts; the home panel on the room anchor | B | T1, T2 | emulated; Quest in T15 |
| T6 | Home from a scene stays in VR; "Back to {scene}" | B | T5 | emulated |
| T7 | Settings, Help and Exit VR at home; the wrist dock at home | B | T5 | emulated |
| T8 | `vrHome`: schema, Tour settings section, validation, export | B | | unit tests, Studio check |
| T9 | The photosphere at home, with the gradient as fallback | A | T1, T8 | emulated, then **Quest** |
| T10 | Stereo previews: schema field and the pure maths | B | | unit tests |
| T11 | The small-splat home: measure first, then enable | A | T9 | **Quest** only |
| T12 | Studio: capture and custom stereo previews | B | T10 | Studio check |
| T13 | Stereo cards in VR | A | T5, T10 | emulated, then **Quest** |
| T14 | Help, manual tests, release notes, one end-to-end check | B | T7, T13 | emulated |
| T15 | The whole flow on the Quest | A | all | **Quest** |

```
A:  T1 ──► T3 ──► T3b ──► T9 ──► T11 ───► T13 ───────────► T15
B:  T2 ► T8 ► T10 ► T12 ► T4 ► T5 ► T6 ► T7 ───────► T14
    (T2 first: T3 needs it)  (after T3b) (after T1)
```

T2 is small and B does it first, so that A can start T3 as soon as T1 is
on the Quest. T1 and T3 do not depend on each other: if T1's Quest session
is delayed, A does T3 first. **T3 can be merged and released on its own**:
it fixes #22 for every existing tour, including those whose visitors enter
VR from inside a scene and never see the home.

B's first four tasks do not touch `src/runtime.ts` (T12 touches only its
own identifiers there), so B is never waiting for A.

### What can run in parallel without touching the same files

| At the same time | Why it is safe |
| --- | --- |
| T1 (A) and T2, T8, T10 (B) | T2 and T10 are new files in `shared/` and `tests/`. T8 is `shared/project.mjs`, `shared/background.mjs`, `src/editor.tsx`, `src/background-editor.tsx`, none of which T1 touches |
| T1 and T3, if two people take them | different identifiers (table below), different new files. Both add one call to `frame`; whoever merges second rebases that one line |
| T3, T3b (A) and T12 (B) | T12's runtime part is `thumbnail` and the `thumbnailPending` lines in `frame`; T3 and T3b own other identifiers (table below) |
| T9, T11 (A) and T4 to T7 (B) | T9 and T11 are `src/background.ts`, `src/xr-shell.ts` and the home-environment lines; T4 to T7 are the cards and menus |
| T13 (A) and T7, T14 (B) | T13 is the image part of a card in `src/xr-home.ts` and `src/xr-loading-card.ts`; T7 is `src/wrist-navigation.ts`, `src/wrist-shortcuts.ts`, `src/wrist-dock.ts` |

Not in parallel: T1 and T3 before T3b (T3b changes the shell of T1 and the
card of T3, and adds to `hitUI`); T3b then T4 (same card class); T5 then T6
then T7 (same panel model); T5 then T13 (same card).

`src/runtime.ts` holds whole functions on single lines. Two people can edit
it at once only by keeping to different identifiers:

| Task | Owns in `src/runtime.ts` |
| --- | --- |
| T1 | new `setTour`, `atXRHome`, `xrHome`, `xrShell`; `setHomeVisible`; the first `sessionstart` listener; the `empty-grid` lines; one call each in `frame`, `hitUI`, `highlight`, `positionWristDock` |
| T3 | `setLoading`; the loading branch of `refreshHud`; the `loading` mount in `positionHud`; the `hud.visible` line; new `loadingCard`; one call in `frame` |
| T3b | the two lines in `selectScene` that attach the mesh and set `firstDisplay`; new `cancelLoading`; the shell's on and off beside `fadeUntil`; one call in `hitUI` for the card |
| T4 | the error branch of `report`; `retryScene` in `showWristNavigation` |
| T5 | `gripMenu`, `pollMenuButton`, `toggleMenu` (their behaviour at home only); one call in `frame` beside `updateXRContentScroll`; the `reset` listener in `watchHeadSafetyTracking` |
| T6 | `exit` in `showWristNavigation`; new `leaveXRHome`; the lines that hide and show `content` |
| T7 | `showWristNavigation`; `positionWristDock` |
| T9, T11 | `setBackground` and where the home asks for it |
| T12 | `thumbnail`, new `stereoThumbnail`, the `thumbnailPending` lines in `frame`, new `onSceneStereoThumbnail` |

New code goes into new files wherever it can, so that `src/runtime.ts` gains
calls, not bodies:

| New file | Holds | First made in |
| --- | --- | --- |
| `src/xr-shell.ts` | the gradient sphere and floor disc that follow the head | T1 |
| `src/xr-home.ts` | the home panel: its group, drawing, hover | T1, grown in T5, T7, T13 |
| `shared/xr-home.mjs` | the home panel's model as plain data: lines, cards, pages, tags | T5 |
| `shared/xr-follow.mjs` | the room anchor rule | T2 |
| `src/xr-attached.ts` | places a group from a room anchor through the rig | T3 |
| `src/xr-loading-card.ts` | the loading and failure cards | T3, T3b, T4 |
| `shared/stereo-preview.mjs` | stereo base, depth range, side-by-side checks | T10 |
| `scripts/xr-home-check.mjs` | the emulated-headset check for all of this | T1, extended by every task |

## Working in this repository

- **Source lines are very long**: whole functions on one line, in
  `src/runtime.ts` above all. Search by identifier; print with `grep -o`,
  `cut -c` or a short script. **Do not reformat a line you do not change**,
  and do not run a formatter over a file: the diff becomes unreadable and
  collides with everyone else's.
- **Standard checks**, run before every commit of every task, whether or
  not the task touches the runtime:
  1. `npx tsc --noEmit`
  2. `npx vite build`
  3. `node --test tests/*.test.mjs`
  4. `node scripts/voxel-xr-teleport-check.mjs`
  5. `node scripts/radix-xr-check.mjs`
  6. `node scripts/xr-home-check.mjs`, once T1 has made it.
  Each task's **Checks** line names only what it adds to these.
- **The emulated headset.** There are two, and the two XR checks above use
  one each:
  - `scripts/voxel-runtime-harness.mjs`, used by
    `voxel-xr-teleport-check.mjs` and to be used by `xr-home-check.mjs`:
    `openViewer(root, {xr: true})` opens the built viewer (`dist/`, so
    `npx vite build` first) in a Chromium on SwiftShader with
    `?diagnostics=1&radixBackend=webgpu-gl`, and `startHeadset(page, head)`
    hands a synthetic session to `renderer.xr.setSession`, with `window.xr`
    to drive it (`xr.head`, `xr.orientation`,
    `xr.point(hand, origin, direction)`, `xr.trigger(hand, down)`,
    `xr.stick(hand, x, y)`, `xr.frames(n)`, `xr.session.referenceSpace`, an
    `EventTarget` on which a check can dispatch `reset`). Browser:
    `SPARK_TEST_BROWSER_CHANNEL` (`msedge` by default, `chrome`, or
    `bundled`).
  - `scripts/radix-xr-check.mjs` builds its own page around `TourRuntime`
    with esbuild, without `viewer.tsx`, and reads each eye's half of the
    headset's framebuffer (`readPixels`). That per-eye read is what T13
    reuses.
  - `npm run check:xr-wrist-menu` is a third check on the same idea and
    must keep passing too.
- **What the emulated headset cannot show.** Its two input sources are
  controllers with gamepads (`targetRayMode: 'tracked-pointer'`): there are
  no hands until a task adds them (T7 does). Both shims set
  `XRWebGLBinding` to `undefined`, so three never uses multiview there: the
  Quest's expected path is not exercised (this matters for T13).
  `startHeadset` bypasses `enterXR` and `requestSession`: a check can show
  that the Enter VR button calls `rt.enterXR`, not that the browser starts a
  session. And it proves nothing about legibility, comfort, depth or frame
  rate.
- `openViewer` clicks **Enter tour** and waits for a ready scene today. T1
  gives it `{enter: false}` to stay on the welcome screen; `startHeadset`
  already works without a scene. `window.tourRuntime` exists only with
  `?diagnostics`, which the harness always sets.
- Acceptance below is marked **[emulated]** (passes on the harness above,
  on this kind of machine) or **[Quest]** (needs a real Quest 3; record
  the result in `TEST_RESULTS.md`).
- `scripts/xr-polish-check.mjs`, `authoring-movement-check.mjs` and
  `editor-warmup-check.mjs` are retired (`TEST_RESULTS.md`). Do not repair
  them here. Before relying on any other existing script named in a task,
  run it once on `main`: a script that already fails there is not this
  work's to fix, and the task's acceptance then rests on
  `scripts/xr-home-check.mjs` and the unit tests.
- Three scripts assert on strings this work changes: `scripts/xr-wrist-menu-check.mjs`,
  `scripts/radix-invalid-scenes-check.mjs`, `scripts/radix-xr-layers-check.mjs`
  ("Return home", "Retry scene"). The task that changes a string updates the
  script in the same commit.
- Every VR size in the README is in the visitor's metres. A group placed
  through the rig's matrix (T3) gets `xrUnit` for free; a group placed in
  world coordinates must multiply by `this.xrUnit`, as `positionHud` does.
- Panels are canvases on planes in the `overlay` scene with
  `depthTest: false`, ordered by `renderOrder`. Keep to that: no DOM overlay,
  no new UI library, no WebXR quad layers.
- Private tour names and pictures stay out of fixtures, checks, commit
  messages and reports. Fixtures use `tests/sog-fixtures.mjs` and invented
  names.
- Owner's rules: replace rather than add; defaults over settings; plain
  words.

---

## T1 · Enter VR on the welcome screen, into the gradient, with a title panel

Engineer A. Needs nothing. **The first thing to put on a headset.**

**Objective.** Where immersive VR is available the welcome screen offers
Enter VR. Pressing it starts a session without loading a scene. The visitor
stands in the default gradient with the floor mark, facing a panel with the
tour's title and description, **Enter tour** and **Exit VR**.

**Files in scope.**
- `src/viewer.tsx`: the title screen's `.actions`; the VR error alert; a call
  to the new `setTour`; a new callback for "a scene was entered from the VR
  home".
- `src/runtime.ts`: T1's identifiers (table above).
- New `src/xr-shell.ts`, `src/xr-home.ts`, `scripts/xr-home-check.mjs`.
- `src/background.ts`: export the hemisphere material that `solid` builds, so
  the shell uses the same blend.
- `src/wrist-panel.ts`: `addSurface`, `button`, `text`, `rounded` take the
  panel's size and pixel density as an argument that defaults to today's
  constants. `createWristPanel` is otherwise unchanged.
- `scripts/voxel-runtime-harness.mjs`: `openViewer(root, {xr, enter: false})`.

**Out of scope.** Scene cards (T5). The loading panel (T3): Enter tour shows
today's loading panel after this task. Settings, Help, the exit question and
the wrist dock at home (T7): the dock is hidden at home and Exit VR ends the
session at once. `vrHome` and any authored environment (T8, T9). The room
anchor (T2, T5).

**Details.**
- `setTour(project, hosting, base)` stores the three without loading
  anything. The viewer calls it as soon as it has a runtime and a project.
- The VR home is the state `homeVisible && renderer.xr.isPresenting`
  (`atXRHome`). It begins when a session starts at the welcome screen, and
  ends when `load` or `visit` clear `homeVisible` or the session ends.
- **Welcome screen.** In the `!started` branch, after Enter tour:
  `supportsVR && <button>…Enter VR</button>` calling `rt.enterXR()`, disabled
  while there is no runtime or project; its text is "Starting VR…" while
  `enteringXR`. The `xrIssue` alert, with Retry VR and dismiss, is rendered
  on the title screen too (today it needs `started`).
- **Shell** (`src/xr-shell.ts`): an inside-out sphere with the hemisphere
  blend of `BackgroundLayer.solid`, top `#22323d`, bottom `#0b151d`, and a
  floor disc 6 m across fading to nothing at its edge with a thin ring at
  1.6 m, on the rig's floor under the head. Both in `overlay`, drawn before
  every panel (`renderOrder` below 0), `depthTest: false`, centred on the
  head each frame (`trackedHeadPosition`), sizes × `xrUnit`. `empty-grid` is
  hidden while it shows.
- **Panel** (`src/xr-home.ts`): its own group in `overlay`, not `hud`. Drawn
  with the wrist panel's functions at 900 px per metre: glass background
  1.36 m wide; brand line 20 mrad; title 44 mrad; description 22 mrad, two
  lines; Enter tour 0.38 × 0.11 m; Exit VR 0.26 × 0.10 m (README section 5).
  Each control is a mesh with `userData.action` and `userData.label`.
- **Placement**, for this task only: once, two frames after the session
  starts (the `menuRecenterFrames` pattern), 1.6 m in front of the head,
  level, its centre 0.225 m below the eyes, facing the head. T5 replaces it.
- `hitUI` tests the panel's children at home; `highlight` tints them.
- Enter tour calls the new viewer callback, which does what `begin()` does
  (sets `started`, `rt.load(project, hosting, base, project.startScene)`), so
  the page behind the session stays in step.
- At home the sticks do not move the visitor; the turning stick still turns
  (`turnXR`). No teleport: there is no `active` scene. Audio stays suspended
  (`setSuspended(!started)` already does this).
- **A legibility sample**, only with `?diagnostics`: under the panel, four
  lines of the same sentence at 20, 22, 24 and 26 mrad, each labelled with
  its size. It is for the Quest judgement below and is removed in T5.

**Acceptance.**
- **[emulated]** With an init script that gives `navigator.xr` an
  `isSessionSupported` answering true, the title screen has a button named
  "Enter VR"; answering false, none. Pressing it calls `rt.enterXR` once
  (a spy on the runtime): the harness cannot follow it into a real
  `requestSession`, so the session for the rest of the check comes from
  `startHeadset`. Note that answering true also turns the renderer into
  `webgpu-gl` (`createRadixBackend`), which is what the harness asks for
  anyway.
- **[emulated]** A `requestSession` that rejects: the existing sentence of
  `reportXRSessionError` and Retry VR are shown on the title screen.
- **[emulated]** `startHeadset` on the welcome screen: `rt.active === null`,
  the session is presenting, `empty-grid` is not visible, the shell is, the
  panel has meshes labelled "Enter tour" and "Exit VR", and the panel's
  centre is 1.6 m (± 1 cm) from the head and 0.225 m below it.
- **[emulated]** `renderer.info.render.calls` at home is at most 14.
- **[emulated]** Right controller aimed at Enter tour, trigger down and up:
  the starting scene loads (`rt.loading` is set, later `rt.ready`), and the
  page's `started` state is true (the title screen is gone from the DOM).
- **[emulated]** Exit VR ends the session and the page shows the title
  screen.
- **[emulated]** Enter VR from inside a scene lands in that scene, without
  shell or home panel. `voxel-xr-teleport-check` and `radix-xr-check` pass
  unchanged.
- **[Quest]** From the welcome screen in Quest Browser: the session starts
  with no scene loaded and no stall; the frame rate is the display's (record
  the number and how it was measured).
- **[Quest]** Seated and standing: which of the four sample lines is the
  smallest that reads without effort; whether the panel is too large, too
  low or too far; whether both buttons can be selected with each controller
  and with each hand. Write the answers into `TEST_RESULTS.md`. **If 24 mrad
  is not the answer, correct the sizes in README section 5 in the same
  commit, before T5 starts.**

**Checks.** The standard checks (this task makes
`scripts/xr-home-check.mjs`); `npm run check:xr-wrist-menu`; the Quest.

---

## T2 · The room anchor rule, as a pure module with tests

Engineer B. Needs nothing.

**Objective.** The rule that decides where an attached panel stands, as
numbers in and numbers out, without Three, the DOM or the runtime.

**Files in scope.** New `shared/xr-follow.mjs`, new
`tests/xr-follow.test.mjs`.

**Out of scope.** Reading the head pose, the rig, any drawing (T3).

**Exports.**

| Function | Does |
| --- | --- |
| `createAnchor(options)` | `options`: `distance` (m), `drop` (m below the eyes), `followYaw` (boolean), and with defaults `yawLimit` 30°, `yawDelay` 0.3 s, `stepLimit` 0.35 m, `heightLimit` 0.25 m, `heightDelay` 0.5 s, `timeConstant` 0.12 s, `maxRate` 120°/s |
| `anchor.reset(head)` | `head` is `{x, y, z, yaw}` in the headset's floor space. Puts the standing point at the head and the heading at its yaw, at once |
| `anchor.update(head, dt)` | Applies the rule of README section 7 and returns `{x, y, z, yaw}`: the panel's centre and the heading it faces from. Yaw eases towards its target (`1 − exp(−dt / timeConstant)`, capped by `maxRate`); the standing point and height ease the same way |
| `anchor.frozen` | while true, `update` returns the last result |

Angles wrap at ±180°. A `dt` above 0.1 s is treated as 0.1 s.

**Acceptance.** Unit tests for: no movement inside every limit over 10 s of
small head motion (± 10°, ± 0.1 m); a 45° turn held 0.2 s then returned
moves nothing; a 45° turn held moves after 0.3 s and is within 2° after a
further 0.6 s; a 170° turn never exceeds 120°/s and never overshoots; a turn
across ±180° takes the short way; `followYaw: false` never turns but still
follows a 0.5 m step and a 0.3 m height change held 0.5 s; a height change
held 0.3 s moves nothing; `reset`; `frozen`; a single `dt` of 2 s. No
headset needed: these are plain unit tests.

**Checks.** The standard checks (the two XR checks must still pass; this
task cannot affect them, so a failure there means `main` was already
failing: see "Working in this repository").

---

## T3 · #22: the loading card stays with the visitor

Engineer A. After T2 only. **A bug fix for every tour as it is today**: it
needs no home, and it can be merged and released before anything else in
this plan.

**Objective.** While a scene loads in VR the loading card is anchored to
the visitor's room, turns to stay in front, and is updated in place, so
that the fault of #22 cannot occur: not when the viewer moves the visitor to
the new scene's entry view, not when they turn or walk during a long load.

**Files in scope.**
- New `src/xr-attached.ts`, `src/xr-loading-card.ts`.
- `src/runtime.ts`: T3's identifiers (table above).
- `src/wrist-panel.ts`: only if T1 has not yet made `addSurface`, `button`,
  `text`, `rounded` take a size; then this task makes that change, exactly
  as T1 describes it, and T1 rebases on it.
- `scripts/xr-wrist-menu-check.mjs` where it expects the loading panel among
  `hud`'s children; a new check for this task, `scripts/xr-loading-check.mjs`,
  which T3b folds into `scripts/xr-home-check.mjs`.

**Out of scope.** The waiting place, hiding the arriving scene and Cancel
(T3b): after this task the visitor still sees the clear colour and the first
splats around the card, as today, and still has no way out during a load.
The failure card (T4): a failure still opens the wrist menu. Real
percentages (#24) and retries (#26): the card reads what `loading` already
holds. The 2D `SceneLoading`. Stereo in the card's preview (T13).

**Details.**
- **`src/xr-attached.ts`**: given a group, an anchor from T2, and each frame
  the viewer pose in the reference space (the `pose.transform` that
  `sampleXRHeading` already reads, or the camera's local transform under
  the rig) and the rig, it sets the group's world position, heading and
  scale to `rig.matrixWorld × anchor pose`. The group stays in `overlay`.
  It freezes the anchor while `xrInputSuspended` or there is no pose.
  Because the rig carries `xrUnit`, the card keeps its apparent size across
  a `vrScale` change without code of its own.
- **`src/xr-loading-card.ts`**: `show(state, base)` builds the card once
  (README section 7: 1.04 × 0.48 m, preview 0.36 × 0.20 m, eyebrow, name,
  phase, bar, percentage slot, slow line; the Cancel button is laid out
  but not drawn until T3b); `update(state)` changes the bar's scale and
  redraws the phase canvas only; `hide()` releases it. The preview is
  `state.cover || state.fallbackCover`, loaded once. The percentage slot
  takes an optional `state.fraction` and `state.percent` (absent today; #24
  supplies them) and otherwise shows `completed / total` on the bar and no
  number. The slow line appears 10 s after `show`.
- Anchor options for the card: `distance` 1.5, `drop` 0.264, `followYaw`
  true. `reset` when the card is shown, from the head pose of that frame.
- `setLoading` in a session calls `show` / `update` / `hide` and no longer
  calls `refreshHud` for loading. `refreshHud` loses its loading branch;
  `positionHud` loses the `loading` mount; `hud.visible` no longer depends
  on `loading`.
- While loading, the wrist dock stays hidden and the menu closed, as today.

**Acceptance.**
- **[emulated]** Two scenes whose entry views are 30 m apart and face
  opposite ways; VR entered from inside scene one, as today. `selectScene`
  of scene two with its files held back: in every frame from the first, the
  card's centre is 1.5 m (± 2 cm) from the head and within 31° of its
  forward direction. (On `main` this fails: write the assertion first, see
  it fail, and say so in the commit.)
- **[emulated]** Head turned 90° and held: after 0.3 s the card moves, and
  1 s later it is within 5° of forward. Head turned 20° and held: the card
  does not move. Head moved 1 m: the card's distance returns to 1.5 m. Head
  lowered 0.5 m and held: the card's height follows.
- **[emulated]** Scene two with `vrScale` 2: the card's apparent size (its
  world width divided by `xrUnit`) is 1.04 m before and after the jump.
- **[emulated]** Ten `setLoading` calls with new phases: the card's meshes
  are the same objects, `renderer.info.memory.geometries` is unchanged, and
  no image request is made after the first.
- **[emulated]** When the scene is ready: the card is gone, `rt.ready` is
  true, the wrist dock is back.
- **[Quest]** With the connection throttled so a load takes 20 s or more,
  between two scenes of an existing tour: turn away, walk two steps, sit
  down, look up. The card is never lost, never shakes while read, and its
  swing is not unpleasant. If the 30°, 0.3 s or 0.12 s numbers need
  changing, change the defaults in T2's module and README section 7
  together.

**Checks.** The standard checks; `node scripts/xr-loading-check.mjs`;
`npm run check:xr-wrist-menu`; the Quest.

---

## T3b · The waiting place and Cancel

Engineer A. After T1 and T3.

**Objective.** While a scene loads in VR the visitor is in the plain
gradient, the arriving scene is not seen until its first view is ready, and
the loading card has Cancel, which goes to the home.

**Files in scope.** `src/runtime.ts` (T3b's identifiers); `src/xr-shell.ts`
(shown while loading); `src/xr-loading-card.ts` (Cancel drawn and
actionable); `scripts/xr-home-check.mjs` (takes in T3's
`xr-loading-check.mjs`, which is then removed).

**Out of scope.** The failure card (T4). Keeping the home's photo or splat
while loading (decision 2, option b).

**Details.**
- **Waiting place.** The shell of T1 is visible while `loading` is set in a
  session, and at home. It is switched on in the frame the fade goes black
  (`fadeUntil`, which `jump` already sets on arrival in VR) and off when
  `firstDisplay` is satisfied, with another 220 ms of `fadeUntil`.
- **The arriving scene.** Find out whether a Radix asset still initialises
  when `mesh.visible` is false. If it does, keep it invisible until the line
  that sets `firstDisplay`, so the waiting place costs nothing. If it does
  not, leave it visible: the shell covers it. Say which in the commit and
  in README section 7.
- **Cancel** → `cancelLoading()`: advance `generation`, `unload()`, set
  `homeVisible`, call `onWristHome` (the page goes to its welcome state).
  The session goes on; the visitor is at the home. `hitUI` tests the card
  while it is shown; both controllers can point at Cancel.
- A load started by Enter VR while a scene was already loading in the page
  (README section 8) shows the waiting place and the card at once.

**Acceptance.**
- **[emulated]** While loading, a ray from the head in any direction hits
  either the card or the shell, and no splat of the arriving scene is
  drawn in front of the shell (read a pixel beside the card in each eye:
  it is the gradient's colour).
- **[emulated]** Cancel: `rt.active === null`, the home panel is visible,
  the session is presenting, the page shows the title screen.
- **[emulated]** When the scene is ready: card and shell are gone and
  `rt.ready` is true; the head's position relative to the scene is the
  entry view's.
- **[Quest]** At arrival nothing around the visitor is seen to move before
  the fade; a load of 20 s in the gradient is not unpleasant; Cancel can be
  selected with a controller and with a hand.

**Checks.** The standard checks; `npm run check:xr-wrist-menu`; the Quest.

---

## T4 · The failure card

Engineer B. After T3b.

**Objective.** A scene that fails to load in VR shows the failure card in
the loading card's place: Try again, Back to home.

**Files in scope.** `src/xr-loading-card.ts`; `src/runtime.ts` (the error
branch of `report`, `retryScene`); `scripts/xr-home-check.mjs`;
`scripts/radix-invalid-scenes-check.mjs` and
`scripts/radix-xr-layers-check.mjs` where they expect "Retry scene" in the
wrist menu after a failed load.

**Out of scope.** Automatic retries (#26). The 2D status line. Errors that
are not a failed scene load (`statusScope === 'navigation'`, VR session
issues): they keep today's path through the wrist menu.

**Details.** In a session, when a load fails (`renderIssue` is set in the
`catch` of `selectScene`): do not set `menuOpen`; replace the loading card
by the failure card on the same anchor, without re-placing it; keep the
shell. Texts from README section 9: title, the sentence with the scene's
name, and for `renderIssue.unsupported` the other sentence and no Try again.
Try again → `selectScene(pendingDestination.id, pendingDestination.viewpoint)`.
Back to home → `cancelLoading()`. The raw message still goes to `onStatus`
and the console.

**Acceptance.**
- **[emulated]** A scene whose source answers 404: the card shows the two
  texts and two buttons; `menuOpen` is false; the card is where the loading
  card was. Try again sets `loading` again. Back to home shows the home.
- **[emulated]** A scene with an unsupported source: the other sentence, one
  button.
- **[emulated]** The 2D page's status line shows the same error as today.

**Checks.** The standard checks; `npm run check:xr-wrist-menu`; `node scripts/radix-invalid-scenes-check.mjs`.

---

## T5 · Scene cards, pages and layouts; the home panel on the room anchor

Engineer B. After T1 and T2. Before starting, read T1's Quest results:
sizes may have been corrected.

**Objective.** The home panel of README section 5 without stereo: heading
row, cards with previews, tags, pages, the one-scene and few-scene layouts,
hover and press feedback; anchored in the room and brought in front on
request.

**Files in scope.** New `shared/xr-home.mjs`, `tests/xr-home.test.mjs`;
`src/xr-home.ts`; `src/wrist-panel.ts` (`galleryCard`, `loadThumbnail`
reused with a size); `src/runtime.ts` (T5's identifiers);
`scripts/xr-home-check.mjs`. Remove T1's legibility sample.

**Out of scope.** Stereo (T13). Settings, Help, exit question, dock (T7).
"Back to {scene}" and "You were here" from a real visit (T6): the model
supports them, nothing sets them yet. Views or bubbles in the home
(decision 3). Search.

**Details.**
- **Model** (`shared/xr-home.mjs`, plain data, tested):
  `homeModel(project, {page, visited, ready})` → brand, title, description,
  main button (`Enter tour` → `project.startScene`, or `Back to {name}` when
  `ready` names a scene), heading, count text, cards
  (`{sceneId, name, label: 'Go to scene: ' + name, thumbnail, tag}`),
  `page`, `pages`, layout (`hero` for one scene, `row` for two or three,
  `grid` otherwise), credit line. Scenes in `project.scenes` order, six a
  page. With no `page` given, the page holding `visited`, else the starting
  scene. Tags: "You were here" on `visited`; otherwise "Start here" on the
  starting scene when there is more than one scene and nothing was visited.
- **Drawing**: cards 0.385 × 0.29 m (image 16:9, name strip 0.075 m),
  hero 0.72 m wide; pager; credit line; lines that have no content are left
  out and the panel is that much shorter. Thumbnails through
  `sceneThumbnail`; the starting scene falls back to `project.cover`; else
  the placeholder with the scene icon and the scene's number.
- Keep decoded images in a small cache keyed by URL (48 entries) so that
  turning a page back does not decode again.
- **Feedback** without rebuilding the panel: the card under a pointer moves
  0.03 m towards the visitor and scales to 1.05 over 0.12 s, its edge turns
  `#aee1fb`, and a name that was cut is shown in full on two lines; while
  pressed it dims to 85 %.
- **Selecting a card** → the viewer callback of T1 with that scene.
- **Pages**: the pager buttons; and the thumbstick of a controller whose ray
  is on a card, pushed beyond 0.6 sideways, re-armed below 0.2 (the
  `turnReady` pattern). That push does not turn the view.
- **Anchor**: `createAnchor({distance: 1.6, drop: 0.225, followYaw: false,
  stepLimit: 0.6, heightDelay: 1})` (README section 5: 0.6 m of steps, or
  0.25 m of eye height held for a second) through `src/xr-attached.ts`. `reset` it: two frames
  after session start; on the reference space's `reset` event; on grip, on
  the left controller's menu button (`gripMenu`, `pollMenuButton`, which at
  home do this and nothing else).

**Acceptance.**
- Unit tests for the model: 1, 2, 3, 4, 6, 7, 24 and 40 scenes (layout,
  cards per page, page count, count text); first page for a starting scene
  that is the 15th; tags in all four cases; a tour with no brand, no
  description, credit off.
- **[emulated]** Tours of 1, 3, 6 and 40 scenes: the number of card meshes
  and their labels; "1 / 7"; next shows scenes 7 to 12; a stick push with
  the ray on a card changes the page and leaves `rig.rotation.y` alone; the
  same push with the ray off the panel turns 30° and leaves the page alone.
- **[emulated]** Card sizes: each card mesh is 0.385 m wide (± 1 mm) at
  `xrUnit` 1 and they do not overlap.
- **[emulated]** A tour without thumbnails makes no image request.
- **[emulated]** Hovering each card in turn does not change the identity of
  any mesh; the hovered card's `position.z` reaches 0.03.
- **[emulated]** Selecting the fifth card sets `rt.loading.sceneId` to that
  scene.
- **[emulated]** Head turned 120°: the panel has not moved. Grip: it is in
  front again within one frame. Head moved 0.7 m: it re-places itself.

**Checks.** The standard checks; `npm run check:xr-wrist-menu`.

---

## T6 · Home from a scene stays in VR

Engineer B. After T5. Decision 4 bites here.

**Objective.** Home in the wrist menu goes to the VR home without ending the
session and without a question. The scene is kept ready; the home offers the
way back.

**Files in scope.** `src/wrist-navigation.ts` (`prompt`, the `leaving`
model for `home`); `src/runtime.ts` (T6's identifiers); `src/viewer.tsx`
(`goHome`, the callbacks); `src/xr-home.ts`;
`scripts/xr-wrist-menu-check.mjs`; `scripts/xr-home-check.mjs`.

**Out of scope.** Home in the 2D header. Exit VR's question.

**Details.**
- The toolbar's Home no longer goes through `prompt` and `actions.exit`.
  It closes the menu, sets `homeVisible` in the session and calls
  `onWristHome` (the page goes to its welcome state). Remove "Return home?", "Leave VR and open the tour home
  screen." and "Return home".
- At home the scene is kept as the 2D home keeps it, but must cost nothing:
  hide `content`, `bubbles`, `viewMarkers`, the description label and the
  splat renderer. **Measure** with `framePerformance` and
  `backend.stats.shown` that a hidden scene adds nothing per frame at home.
  If it does, call `unload()` on Home instead and drop "Back to {scene}"
  for a plain Enter tour; say which in the commit and in README section 13.
- The home model gets `visited` and `ready` = that scene. **Back to
  {scene}** fades (220 ms), clears `homeVisible`, shows the scene again
  where the visitor left it, and tells the page (`started` true).
- Leaving home for any other scene goes through `selectScene` as usual.

**Acceptance.**
- **[emulated]** In a scene: wrist menu → Home. The session is still
  presenting; the home panel is visible; the page shows the title screen;
  no question was shown. The main button's label is "Back to {name}" and
  that scene's card has the tag.
- **[emulated]** `backend.stats.shown === 0` at home.
- **[emulated]** Back to {scene}: within ten frames `rt.ready` is true,
  `rt.loading` was never set, and the head is where it was (± 1 cm).
- **[emulated]** `npm run check:xr-wrist-menu` passes with its Home case
  rewritten.

**Checks.** The standard checks; `npm run check:xr-wrist-menu`.

---

## T7 · Settings, Help and Exit VR at home; the wrist dock at home

Engineer B. After T5.

**Objective.** The home's three footer buttons work, by showing the wrist
menu's own panel in the home panel's place; the wrist dock at home is a
title and one button.

**Files in scope.** `src/wrist-navigation.ts` (`model`: a home variant),
`src/wrist-shortcuts.ts`, `src/wrist-dock.ts` (an icon for the one button),
`src/runtime.ts` (`showWristNavigation`, `positionWristDock`),
`src/xr-home.ts`, `scripts/xr-home-check.mjs`;
`scripts/voxel-runtime-harness.mjs`: `startHeadset(page, head, {hands:
true})` gives input sources with `hand` set and no `gamepad`, as a browser
reports tracked hands (the harness has controllers only today). Keep the
default as it is so that the existing checks do not change.

**Out of scope.** Any change to the settings themselves
(`getWristSettingsPages`). The menu inside scenes, apart from what T6 did.

**Details.**
- Settings and Help set the menu's tab and show `createWristPanel`'s panel
  at the far placement's scale (0.6 × `xrUnit`) on the home panel's anchor,
  with the home panel hidden. Its toolbar at home has Settings and Tour
  help only; Back and Close return to the home panel.
- Help rows at home: README section 9 (five rows; the stick named by
  `swapSticks`).
- Exit VR at home shows the existing exit question in the same panel; Exit
  VR there calls `exitXR`.
- The dock at home: `createWristDock` with no modes and no views, the
  tour's title as its text, and its one button showing the home icon and
  calling the anchor's `reset` ("Bring the menu here"). Hands reach it with
  the other hand, as today.
- While the menu panel is shown at home the stick does not change pages.

**Acceptance.**
- **[emulated]** Settings: the panel's title is "Settings", its tabs are
  exactly Settings and Tour help, the three rows are today's. Movement →
  Turning toggles `rt.snap`. Back shows the home panel with the same page
  as before.
- **[emulated]** Help: five rows with the texts of the wording table.
- **[emulated]** Exit VR → the question → Stay in VR returns; Exit VR ends
  the session.
- **[emulated]** With hands (`startHeadset(..., {hands: true})`): the
  dock is visible at home, has one actionable mesh labelled "Bring the menu
  here", and selecting it puts the panel in front of the head.

**Checks.** The standard checks; `npm run check:xr-wrist-menu`.

---

## T8 · `vrHome`: schema, Tour settings, validation, export

Engineer B. Needs nothing.

**Objective.** An author can choose what surrounds headset visitors at
home, with the editor that exists; the choice is stored, validated and
exported. Nothing draws it yet (T9).

**Files in scope.** `shared/project.mjs` (`ProjectSchema`,
`validateProject`, `allReferences`); `shared/background.mjs` (the home's two
colours); `src/editor.tsx` (Tour settings, after Cover image);
`src/background-editor.tsx` (optional props: section title, a hint per
type, whether splat is offered, single `.sog` only);
`tests/background.test.mjs` and a project test; `scripts/background-check.mjs`.

**Out of scope.** Drawing (T9, T11). The splat type in the menu: the prop
that offers it is off until T11. A scene's own Background section.

**Details.**
- `vrHome: BackgroundSchema.optional()` on the project.
- `homeColors(project)` in `shared/background.mjs`: the two colours of a
  `solid` `vrHome`, else top `#22323d`, bottom `#0b151d`.
- Validation, with the sentences of README section 9: a panorama or splat
  without a source; a splat that is not a single `.sog`
  (`sogEntryType(splatEntryName(source)) === 'archive'`).
- `allReferences` lists the panorama's source or the splat's reference as it
  does for a scene's background.
- Tour settings: `InspectorSection title="VR home"`, the sentence under it,
  and `BackgroundEditor` bound to `project.vrHome`, shown as Solid color
  with the default colours while the field is absent. The field is written
  only when the author changes something.

**Acceptance.** No headset, emulated or real, is involved: unit tests
and the Studio on software rendering.

- Unit tests: a project with each `vrHome` type parses; the two validation
  sentences; `allReferences` contains the file; a project without the field
  is unchanged by parse and save; `ProjectSchema.parse` of a project with an
  unknown top-level key succeeds (this is why older viewers can read newer
  tours).
- Studio check (Electron, software rendering): Tour settings shows "VR
  home"; choosing a panorama, saving, reopening and exporting leaves the
  image in the export and `vrHome` in `config/tour.json`; the menu has no
  Gaussian splat entry.
- The scene tab's Background section looks and behaves as before.

**Checks.** The standard checks; `xvfb-run -a node scripts/background-check.mjs`.

---

## T9 · The photosphere at home, with the gradient as fallback

Engineer A. After T1 and T8.

**Objective.** At home the author's `vrHome` is shown; the visitor never
waits for it and never sees it fail.

**Files in scope.** `src/background.ts` (panorama: scale down above the
device's texture limit); `src/runtime.ts` (`setBackground`, the home's
call); `src/xr-shell.ts` (fading out and in); `src/viewer.tsx` (the
low-priority fetch); `scripts/xr-home-check.mjs`;
`tests/radix-background.test.mjs` if the panorama path changes.

**Out of scope.** The splat type (T11). Stereo panoramas.

**Details.**
- At home, load `project.vrHome` through the existing `BackgroundLayer`
  (`setBackground`), exactly as a scene's background is loaded. The shell
  stays visible until that load resolves, then its opacity goes to 0 over
  0.6 s. If the load rejects, the shell stays and nothing is reported to
  `onStatus`.
- A `solid` `vrHome` only gives the shell its colours; nothing is loaded.
  The floor disc shows for `solid` and while a panorama or splat is not yet
  shown, and fades with the shell.
- Leaving home: the shell is switched on under the fade and the background
  is cleared, which `clearScene` already does. Coming home loads it again.
  With T6's kept scene, the scene's own background is put back on "Back to
  {scene}".
- `BackgroundLayer.load`, panorama: when the image is wider than the
  renderer's texture limit or 8192, draw it once to a canvas of that width
  (the way `imagePanel` does) before making the texture. This applies to
  scenes too.
- `src/viewer.tsx`: when `supportsVR` and the tour has a panorama or splat
  `vrHome`, `fetch` it once with low priority after the configuration is
  read, so that it is in the browser's cache.

**Acceptance.**
- **[emulated]** A tour with a small generated panorama: at home
  `scene.background` becomes that texture and the shell's opacity reaches
  0; the first frame at home already shows the gradient.
- **[emulated]** The image answering 404, or after 30 s: the shell stays,
  `rt.status` is empty, the page shows no error.
- **[emulated]** Choosing a scene: the shell is opaque in the next frame and
  the panorama's texture is disposed. Home again: it loads again.
- **[emulated]** A 12,000 px wide image is drawn at no more than 8192.
- **[Quest]** With 4096 × 2048 and 8192 × 4096 images: time until it shows;
  frame rate with the panel visible; that the tab is not reloaded for
  memory after ten home → scene → home rounds; how the picture looks
  straight up and straight down. Record in `TEST_RESULTS.md`, and correct
  the size advice in README sections 4 and 9 if 8192 is not safe.

**Checks.** The standard checks; `npm run check:xr-wrist-menu`; `node scripts/hemisphere-background-check.mjs` and
`node scripts/panorama-loading-check.mjs`.

---

## T10 · Stereo previews: the schema field and the pure maths

Engineer B. Needs nothing. Decision 5 bites here.

**Objective.** Everything about a stereo preview that can be decided without
a renderer.

**Files in scope.** `shared/project.mjs` (`scene.stereoThumbnail`, a file
reference, optional; in `allReferences`); `shared/viewpoints.mjs`
(`sceneStereoThumbnail(scene)`); new `shared/stereo-preview.mjs`,
`tests/stereo-preview.test.mjs`.

**Out of scope.** Capturing (T12), showing (T13).

**Exports** of `shared/stereo-preview.mjs`:

| Function | Returns |
| --- | --- |
| `depthRange(distances, rays)` | `{near, far}`: the 5th and 95th percentile of the hit distances; `far` is `Infinity` when fewer than three quarters of the `rays` hit; `null` when fewer than six hit |
| `stereoBase({near, far, hfov, budget = 1/30, maxRatio = 0.2})` | metres between the two cameras: `(2·tan(hfov/2)·budget) / (1/near − 1/far)`, at most `maxRatio × near` |
| `eyeShift({base, near, hfov, width})` | pixels by which each eye's picture is shifted so that `near` has no disparity |
| `disparity(z, {base, near, hfov})` | disparity at depth `z` as a fraction of the picture's width, after the shift |
| `sideBySideIssue(width, height)` | `''`, or the refusal sentence of README section 9 when the ratio is outside 2.6 to 4 |
| `eyeCrops(width, height)` | the two source rectangles, each 16:9 about the middle of its half |
| `STEREO_SIZE` | `{width: 1280, height: 360}` |

**Acceptance.** No headset, emulated or real, is involved: unit tests
and the Studio on software rendering. Unit tests: `near` 1.15 m, `far` infinite, `hfov` 79.3° →
0.0635 m (± 1 mm); `near` 10 m → 0.552 m; `disparity(near)` is 0 and
`disparity(Infinity)` equals the budget; `near` 2 m and `far` 2.1 m → the
cap `0.4 m`; percentiles on a known list; 20 hits of 35 gives an infinite
`far`; 5 hits gives `null`; a 3840 × 1080 image is accepted and cropped to
two 1920 × 1080 halves; a 1920 × 1080 image is refused; a 2560 × 800
image is accepted and each half cropped to 1280 × 720. Schema: a scene with
and without the field parses; `allReferences` lists the file.

**Checks.** The standard checks.

---

## T11 · The small-splat home: measure first, then enable

Engineer A. After T9. Decision 1 bites here: under option (b) skip the gate
and enable at once.

**Objective.** Know what size of splat holds the headset's frame rate in the
home, and offer the splat kind to authors only with that as its stated
limit.

**Files in scope.** `TEST_RESULTS.md`; then, if the result allows:
`src/editor.tsx` (the prop that offers the splat type),
`src/background-editor.tsx` (the hint with the limit), `shared/project.mjs`
(a warning above the limit), README sections 4 and 9.

**Out of scope.** Making splats faster. Streamed splats as a home.

**Details.**
- Make single `.sog` files of one compact, enclosed place (a room or a
  courtyard, so that it fills the view as a home would) at about 25,000,
  50,000, 100,000, 200,000 and 400,000 splats. Use a scan that may be kept
  in the repository's fixtures, or keep the files out of Git and describe
  how they were made.
- For each, set it as `vrHome` (the viewer path exists since T9:
  `BackgroundLayer` loads a splat), enter VR from the welcome screen on the
  Quest at full eye resolution, look around for a minute with the panel
  visible, at 72 Hz and at 90 Hz. Record fresh frames per second and the
  worst second (`framePerformance`, and the headset's own counters as the
  renderer review did).
- The limit is the largest size at which the display's rate is held and no
  second falls below 95 % of it. Also record the time from Enter VR to the
  splat showing, and whether the first draw stalls.
- If the limit is useful (the owner decides, with the numbers and a picture
  of each size): switch the splat type on in Tour settings → VR home, put
  the limit in its hint, and warn in validation above it.
- If not: leave it off and write the numbers into README section 4.

**Acceptance.** **[Quest]** The table exists in `TEST_RESULTS.md` with
method, sizes, both refresh rates and the worst second. Either the splat
type is offered with a measured limit in its hint, or README section 4 says
why it is not.

**Checks.** The Quest. If the menu changed: the standard checks and
`xvfb-run -a node scripts/background-check.mjs`.

---

## T12 · Studio: capture and custom stereo previews

Engineer B. After T10. Decision 6 bites here.

**Objective.** A scene gets a stereo preview together with its starting
view's thumbnail; an author can supply their own; both are files in the
project and travel with exports.

**Files in scope.** `src/runtime.ts` (T12's identifiers);
`src/editor.tsx` (the `onViewpointThumbnail` effect; the Scene thumbnail
section); `desktop/main.cjs` and `desktop/preload.cjs` (one handler,
`asset:preview-save`); `src/env.d.ts` or wherever `window.studio` is typed;
a new Studio check `scripts/stereo-preview-check.mjs`.

**Out of scope.** Showing stereo anywhere (T13). Stereo thumbnails for
views other than a scene's starting view. Changing the 320 × 180 thumbnail.

**Details.**
- `stereoThumbnail()` in the runtime, editing only, not in a session:
  1. cast 7 × 5 rays through the view against `this.mesh` (the pick that
     `click` uses) and pass the distances to `depthRange`; `null` → return
     `null`;
  2. `stereoBase` and `eyeShift` with the camera's horizontal field of view
     for a 16:9 picture;
  3. render twice as `thumbnail()` renders once (same helpers hidden), the
     camera moved ∓ half the base along its own right-hand direction and
     `setViewOffset` shifting the picture; restore the camera exactly;
  4. draw both into a 1280 × 360 canvas, left eye left, and return
     `toDataURL('image/jpeg', 0.8)`.
- In `frame`, where `thumbnailPending` fires: when the view is the active
  scene's entry view and the scene's `thumbnailMode` is not `custom`, also
  call `onSceneStereoThumbnail(sceneId, stereoThumbnail())`.
- `asset:preview-save` (pattern: `asset:image-file`, inside
  `resourceImports.run`): takes a JPEG data URL of at most 2 MB, writes
  `media/<uuid>.jpg`, returns the reference. Nothing else is accepted.
- The editor stores the reference in `scene.stereoThumbnail` when the scene
  has none or the capture was asked for by "Refresh starting screenshot"
  (which already deletes the entry view's thumbnail and goes there).
- Scene thumbnail section: the row of README section 6 with its three status
  texts, "Choose side-by-side image…" and "Clear". A chosen file is read in
  the renderer, checked with `sideBySideIssue`, cropped with `eyeCrops`,
  drawn to 1280 × 360 and saved through the same handler.
- Only under decision 6 (b): Tools → "Capture 3D previews for all scenes",
  which visits each scene's starting view in turn and waits for the capture.

**Acceptance.** No headset, emulated or real, is involved: unit tests
and the Studio on software rendering.

- Studio check, with a fixture of two coloured groups of splats at 2 m and
  at 12 m: after arriving at the starting view the scene has
  `stereoThumbnail`; the file exists, is a 1280 × 360 JPEG under 300 kB;
  in it the near group's centre differs between the halves by at most
  3 px, the far group's is further right in the right half by between 5
  and 24 px; the editor's camera is where it was (position and projection
  equal to 1e-6).
- A view of empty space: no stereo preview, the status says so.
- With "Custom image" as the thumbnail source nothing is captured.
- A 3840 × 1080 side-by-side image is accepted and saved at 1280 × 360; a
  1920 × 1080 image is refused with the sentence; Clear removes the field.
- Export contains the preview file; `config/tour.json` names it.
- The 320 × 180 thumbnail is byte-for-byte what it was for the same view.

**Checks.** The standard checks; `xvfb-run -a node scripts/stereo-preview-check.mjs`;
`xvfb-run -a node scripts/viewpoints-check.mjs`.

---

## T13 · Stereo cards in VR

Engineer A. After T5 and T10 (T12 is not needed: use a drawn test pair).

**Objective.** A card whose scene has a stereo preview shows it with depth:
each eye its half. Everything else falls back to mono without a word.

**Files in scope.** `src/xr-home.ts` (a card's image),
`src/xr-loading-card.ts` (its preview), `scripts/xr-home-check.mjs`, a test
image in the check's fixtures.

**Out of scope.** The wrist gallery inside scenes (stays mono). Any visitor
setting.

**Details.**
- **The eye-aware material** (README section 6). A node material for a
  plane that shows one half of a side-by-side texture per eye: in the
  vertex stage, `view = camera.isMultiViewCamera ? builtin('gl_ViewID_OVR')
  : cameraIndex` (the choice three's own `nodes/accessors/Camera.js` makes),
  the UV's x becomes `uv.x * 0.5 + view * 0.5`, inset half a texel at each
  half's edges, and passed to the fragment stage as a varying. Outside a
  session (`cameraIndex` 0) it shows the left half, which is a correct
  mono picture. Per-eye layers (1 and 2) are **not** used: under multiview
  `WebGLBackend` draws both eyes in one pass and skips its per-eye layer
  test, so both planes would reach both eyes.
- **First, on the Quest, before the rest**: one plane in the home with this
  material and a test picture, a red "L" on the left half and a blue "R" on
  the right. Check, closing one eye and then the other, that each eye sees
  its letter, on the default path. Record which path that was: with
  `?diagnostics`, `tourRuntime.backend.stats.backend` and
  `tourRuntime.renderer.xr._useMultiview`, read once from a remote console
  during the session. If the browser has
  `XRGPUBinding`, repeat with `?radixBackend=webgpu`. If the letters are
  wrong or the same in both eyes, stop and report: nothing else in this
  task is worth building until they are right.
- A card with `sceneStereoThumbnail(scene)`: show the mono thumbnail at
  once; fetch the pair (only for cards on the current page, and the next
  page when idle); when it has decoded and its ratio is between 2.6 and 4,
  swap the card's image to the pair with the eye-aware material, with a
  0.15 s cross-fade. One image, one texture, one plane, which is also the
  card's hit plane.
- The hero card and the loading card's preview do the same.
- A failed or wrong-shaped file leaves the mono thumbnail and logs once to
  the console.

**Acceptance.**
- **[emulated]** A tour whose first scene has a pair that is plain red on
  the left and plain blue on the right: after loading, reading the emulated
  headset's two eye rectangles at the card's centre gives red in the left
  and blue in the right (the per-eye read that `radix-xr-check.mjs` does).
  This proves the `cameraIndex` path only: the emulated headset never uses
  multiview.
- **[emulated]** The card's plane is still what a controller ray returns,
  and in the flat page (no session) the same material shows red.
- **[emulated]** A pair answering 404, and a 16:9 image in its place: the
  mono thumbnail stays; no error reaches the page.
- **[emulated]** A page of six stereo cards requests six pair files, and
  none for other pages until the page is idle.
- **[Quest]** The L and R picture above, on the default path (multiview
  expected). This is the only proof of the multiview path.
- **[Quest]** With real captures from T12 if they exist, else drawn pairs
  with layers at known depths: eyes not swapped; the picture reads as
  behind the card's surface; looking from card to card for a minute is
  comfortable; the one-scene card is comfortable; frame rate at home is
  unchanged. If the depth is too strong or too weak, change `budget` in
  T10's module and README section 6 together.

**Checks.** The standard checks; `npm run check:xr-wrist-menu`.

---

## T14 · Help, manual tests, release notes, one end-to-end check

Engineer B. After T7 and T13.

**Objective.** The documents say what the viewer now does, and one check
walks the whole flow on the emulated headset.

**Files in scope.** `src/editor-help.tsx` (the topic of README section 9);
`shared/onboarding.mjs` ("Explore in a headset": Enter VR is on the welcome
screen; Home stays in VR); the VR paragraph in `src/viewer.tsx`'s settings
dialog and `ControlsHelp` in `src/ui.tsx` only where they say something now
untrue; `MANUAL_TESTS.md`; `RELEASE_NOTES.md`; `README.md` of the
repository where it describes entering VR; `scripts/xr-home-check.mjs`.

**Out of scope.** Behaviour. The version number and release (`AGENTS.md`;
the owner decides when).

**Details.** The check, from a cold page, on a three-scene tour with one
stereo pair and a panorama `vrHome`: welcome screen has Enter VR → session
at home, gradient first, panorama after → three cards, the first tagged →
select the second → shell and loading card, which follows a 90° head turn →
scene ready → wrist menu → Home → still in VR, "Back to …" and the tag →
Settings and back → a third scene whose file answers 404 → failure card →
Back to home → Exit VR → the question → the page shows the welcome screen.

`MANUAL_TESTS.md` gains what only a headset can judge, each as one line:
legibility of the home panel seated and standing; the loading card during a
slow load while turning and walking; arrival in a scene without visible
motion; stereo cards; hands only; one controller; a scene with a VR scale
other than 1; taking the headset off at home and during a load.

**Acceptance.** `node scripts/xr-home-check.mjs` passes on software
rendering in under five minutes. No document or help text says that a scene
must be entered before VR, or that Home leaves VR.

**Checks.** The standard checks; `npm run check:xr-wrist-menu`.

---

## T15 · The whole flow on the Quest

Engineer A. Last.

**Objective.** Confirm the finished flow in the headset it is for, with a
real tour, and write down what does not hold.

**Files in scope.** `TEST_RESULTS.md`; `MANUAL_TESTS.md` if a test needs
rewording. Code only for faults found, each as its own small commit.

**Out of scope.** New features. Tuning sizes that T1 settled, unless the
full panel shows a problem the title panel could not.

**Details.** Do the lines T14 added to `MANUAL_TESTS.md` on a Quest 3, with
a real tour of several scenes on a normal and on a throttled connection, in
Quest Browser, with controllers and with hands, seated and standing. Then
the same on a second headset or browser if one is at hand.

**Acceptance.** **[Quest]** `TEST_RESULTS.md` records, for each line: what
was done, what was seen, and for anything that failed a one-sentence
description and a picture or recording. Frame rate at home (gradient,
photosphere, and splat if enabled) and in the waiting place is stated with
its method. Anything that does not hold is listed for the owner.

**Checks.** The Quest; the standard checks after any fix.
