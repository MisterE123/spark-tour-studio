# Visitor navigation: implementation plan

The design is `README.md` in this folder. Read it first, and keep
`mockup.html` open beside the code: it is the intended result, frame by
frame, and its sources (`src/mockup.css`, `src/mockup.js`) carry every size,
colour and timing. Port the values, not the code: the mockup draws its
frames side by side, so its width rules are container queries where the
viewer needs media queries, and it builds HTML strings where the viewer uses
React.

- Every visible string and accessible name: README section 7.
- Every size and place: README sections 4 and 5, and `src/mockup.css`
  ("THE DESIGN" onwards).
- Every state: README section 6, and the mockup bar's "Show" menu.

## Base

`main` of `MisterE123/spark-tour-studio` at daa32a8 (1.26.0), which already
has b35f26d (#15, #16, #17: the coach at the bottom left without its
explanation text, the mouse-look note at the bottom right, the reopen ?
centred). This folder is on branch `claude/design-navigation` (from 4ce1b2b);
copy `specs/navigation/` to the task branch, or merge that branch, so the
mockup is at hand. Each task is a branch from `main`, or from the branch of
the task it needs while that has not merged.

The owner has reviewed the design (README section 15). Decisions 1 to 5 of
the first review are settled as recommended, so no task waits on them: T3
keeps the mode when a view is chosen, T2 follows the glass shade and
branding with white for the current scene, T4 puts Home in More, T5 drops
the ✕ on the pointer group, and the title screen's `<select>` stays. His
change to the phone's bottom row (README 5.3) is part of T4. It opens one
decision (README section 12: does each new scene bring the row up?); T4
builds the recommended answer (yes) and does not wait for it: the other
answer is one condition.

## Working in this repository

- **Source lines are very long**: a component, a CSS block or a whole method
  is often one line. Find code by identifier (`grep -n`, `grep -o '.\{0,200\}name.\{0,200\}'`
  or a short script), not by line number. **Do not reformat lines you do not
  change**; change the identifiers you need and leave the rest of the line
  byte for byte. A diff that rewraps `viewer.tsx` or `style.css` will not be
  reviewed.
- Checks, from the repository root, after every task:
  - `npx tsc --noEmit`
  - `npx vite build`
  - `node --test tests/*.test.mjs` (`npm test`)
  - `node scripts/mobile-viewer-check.mjs` (needs the build; set
    `SPARK_TEST_BROWSER_CHANNEL=chrome` where Edge is not installed; it runs
    the real viewer under software rendering, so it works without a GPU)
  - plus the scripts named in the task. They take the same environment
    variable; most need `npx vite build` first.
- `node specs/navigation/src/shots.mjs --check` checks the mockup only; run
  it if you change the mockup.
- No new setting, no new field in `shared/project.mjs`, no tour data in tests:
  use invented names, as `scripts/mobile-viewer-check.mjs` does.
- Keep these names, which checks and the headset rely on: the group "Movement
  mode", the class `mode-tabs` and its `pending` class, the mode buttons'
  names (Viewpoints, Walk, Free fly), "Touch movement pad", Jump, Crouch, Fly
  up, Fly down, "Viewing settings", "About this view", "Show me around",
  "Tour guide", `data-guide` values.

## Tasks

| Task | What | Needs | Ships alone? |
| --- | --- | --- | --- |
| T1 | `scenePreview`: one picture per scene | | Yes (no visible change) |
| T2 | Scene cards: the scenes panel and sheet | T1 | **Yes: the smallest shippable step that the owner will see (#14)** |
| T3 | The bottom row: modes and views, desktop and phone | | Yes |
| T4 | Phone top row and More; guide keeps the rows; the bottom row goes down and its handle brings it back | T2, T3 | Yes (finishes #19) |
| T5 | Desktop pointer group and help card | | Yes |
| T6 | Status line sentences | | Yes |
| T7 | Guide and hint wording | T5 for the hints | Yes |
| T8 | Documents, manual tests, after-captures, real devices | T2–T7 | — |

```
T1 ─► T2 ──────────────┐
T3 ────────────────────┼─► T4 ─┐
T5 ─► T7 ──────────────┤       ├─► T8
T6 ────────────────────┘───────┘
```

### Which touch the same files

| File | Tasks | Their parts (identifiers) |
| --- | --- | --- |
| `src/viewer.tsx` | T2, T3, T4, T5, T6 | T2: `nav.viewer-scene-picker` and the `onScene` prop. T3: `modes`, `views`, `div.viewer-bottom`, the `{started&&modes}` in Settings, the `onView` prop. T4: the `compact?…MobileTourControls…` condition and its props, and the phone's `rowDown` state. T5: `nav.viewer-tools` (the Tour help line) and `NavigationCoach`. T6: the status block (`div.status`, `role="status"`) |
| `src/mobile-tour-controls.tsx`, `.css` | T2, T3, T4 | T2: `compact-scene-name` and the `<select>` in the sheet. T3: `compact-viewer-bottom`, `compact-view-switcher`, `mobile-mode-choice`, `mobile-view-list`. T4: the rest (`compact-menu-button`, the sheet) |
| `src/style.css` | T3, T5, T6 | T3: `.viewer-bottom`, `.viewer-navigation-dock`, `.viewpoints`, `.tour-viewpoint`. T5: `.navigation-coach…`, `.movement-help-reopen`, `.mouse-captured-hint`. T6: `.status` |
| `src/ui.tsx` | T4, T7 | T4: `TouchPad` (a touch on it puts the row down). T7: `ControlHints` |
| `src/navigation-dock.tsx`, `.css` (new in T3) | T3, T4 | T3: the row. T4: the phone handle and the row's down state |
| `src/runtime.ts` | T6 | `report`, the strings in `setMode` |
| `shared/viewpoints.mjs` | T1 | new export only |
| `shared/onboarding.mjs` | T7 | `guideSteps` strings |

So: **T1, T3, T5 and T6 can run at the same time** (different identifiers in
`viewer.tsx` and `style.css`; merge in any order, resolving only adjacent
lines). T2 can start beside them once T1 is in. **T2 and T3 both edit
`mobile-tour-controls.tsx`** in different elements; whoever merges second
rebases. **T4 waits for T2 and T3**, because it removes the sheet they empty.
T7 follows T5 because both change the help card's content.

New files avoid most conflicts: put the new pieces in new components
(`src/scene-picker.tsx` and `.css` for T2, `src/navigation-dock.tsx` and
`.css` for T3, `src/pointer-help.tsx` for T5) and keep the edits to
`viewer.tsx` to the lines that mount them.

---

### T1. `scenePreview`: one picture per scene

**Objective.** One function gives the picture a scene card shows, so the
viewer, and later the headset (#21), agree.

**In scope.** `shared/viewpoints.mjs`: add
`scenePreview(scene)` = `sceneThumbnail(scene)` || the `thumbnail` of the
first view in `listedViewpoints(scene)` that has one || `''`. A test in
`tests/navigation.test.mjs` (or a new `tests/scene-preview.test.mjs`).

**Out of scope.** Changing `sceneThumbnail` or its callers (title screen,
loading screen, wrist menu, object browser). Studio.

**Acceptance.**
- Custom mode with an image: that image. Custom mode with none: the first
  listed view's picture. Starting-view mode: the entry view's picture, else
  the first listed view's, else `''`. An unlisted view's picture is never
  used. A scene with no pictures: `''`.
- Older tours (no `thumbnailMode`, a `thumbnail` set) give that `thumbnail`.

**Checks.** `npx tsc --noEmit`, `node --test tests/*.test.mjs`.

---

### T2. Scene cards: the scenes panel and sheet

**Objective.** The scene's name opens the scenes as cards with pictures, on
desktop and phone (README 4.2, 5.1, 5.2). Replaces both `<select>`s in the
tour (not the title screen's).

**In scope.**
- New `src/scene-picker.tsx` and `src/scene-picker.css`: the scene button
  (desktop box, phone pill; for one scene a plain box), the panel (desktop,
  non-modal, hanging from the button) and the sheet (phone; portrait from the
  bottom, landscape along the left; modal, focus kept inside, as
  `MobileTourControls` does today), the cards, the filter from 13 scenes, the
  count, keyboard (arrows by card and by row, Home, End, Enter, Space, Esc),
  focus to the current card on opening and back to the button on closing,
  the accessible names of README section 7. Pictures with
  `scenePreview` and `tourThumbnailUrl`, `alt=""`, `loading="lazy"`,
  `decoding="async"`; no picture: the `image_arrow_up` icon.
- `src/viewer.tsx`: `nav.viewer-scene-picker` becomes the scene button; the
  picker calls `rt.selectScene(id)` with `setRequested(null)`, as the
  `<select>` does. The panel follows the button in the tab order.
- `src/mobile-tour-controls.tsx`: `compact-scene-name` opens the scenes
  sheet (not the Tour controls sheet); the `<select>` leaves the sheet.
- Reduced motion and reduced transparency as README section 8.
- Scripts that used the `<select>`: `scripts/mobile-viewer-check.mjs`
  (`getByRole('combobox',{name:'Scenes'})`), `scripts/viewer-onboarding-check.mjs`
  (`combobox` "Scenes"). Change them to open the picker and click a card.

**Out of scope.** The bottom row, the Tour controls sheet's other contents
(T4), the title screen's `<select>` and `TourDirectory`, the headset.

**Acceptance.**
- Desktop, three scenes: one click on the scene name shows three 200 px
  cards in a 648 px panel 8 px under the top row; the current card is
  outlined, says "You are here", has `aria-current="true"` and has focus.
- Two scenes: a 438 px panel. One scene: the top-left box is not a button
  and has no chevron. 24 and 40 scenes: the filter is there; typing "house"
  in the mockup's tour leaves "4 of 24"; "zz" shows "No scene has that
  name.".
- Choosing the current card closes the panel; another card closes it and the
  loading screen for that scene appears. Esc, ✕, the button and a click on
  the scene close it; focus is then on the scene button.
- Phone portrait 390 × 844: the pill opens a sheet of two columns; landscape
  844 × 390: a left panel of three columns. Tab does not leave the sheet.
- A scene whose views have no pictures shows the icon card with its name.
- At glass shade 0, 0.26 and 0.7, and with reduced transparency, the names on
  cards stay readable (compare with `shots/*-glass-*`).
- `mobile-viewer-check.mjs` and `viewer-onboarding-check.mjs` pass.

**Checks.** The four standard checks; `node scripts/viewer-onboarding-check.mjs`;
`node scripts/tour-directory-check.mjs` (it relies on the scene loading
screen and Retry).

---

### T3. The bottom row: modes and views, desktop and phone

**Objective.** One bottom row with the modes and the views of this scene,
on screen on desktop and phone (README 4.3, 4.4, 5.1, 5.2); on a phone T4
then lets it go down behind a handle (README 5.3).

**In scope.**
- New `src/navigation-dock.tsx` and `.css`: the modes (buttons, or a label
  for one mode; the pending state with the inner bar and `aria-busy`), the
  rule, the view stepper (‹ current › with picture, name, "n / total", the
  away-from-a-view form "Views · total", wrap-around), the reel of view
  cards (open from the current-view button, current card centred, stays open
  after a choice, Esc closes). Desktop and phone forms (README 5.1: icon over
  name, 46 px; landscape 40 px; under 380 px, and in landscape under 640 px,
  no arrows: they leave room for T4's handle; under 360 px mode buttons
  48 px). Width rules of README 4.1 (under 960, under 780) as media queries.
  Give the row's `nav` an `id` (T4's handle names it in `aria-controls`) and
  wrap it in a line that T4 can add the handle to.
- `src/viewer.tsx`: `div.viewer-bottom` mounts the dock (caption above it as
  today); the phone mounts the same dock instead of `compact-viewer-bottom`;
  remove `{started&&modes}` from Settings → Movement. Choosing a view calls
  `rt.jump(id)` without first switching to Viewpoints (settled by the owner; today's
  phone `onView` does `rt.setMode('jumps')`).
- Phone caption: the view's name in bold, then its description.
- `src/mobile-tour-controls.tsx`: remove `compact-viewer-bottom`,
  `mobile-mode-choice` and `mobile-view-list` from the sheet.
- `src/style.css`: remove the rules for `.viewpoints` and `.tour-viewpoint`
  only (search by selector; leave other rules on those lines alone).
- Scripts: `scripts/scene-navigation-check.mjs` (`tour-viewpoint`),
  `scripts/mobile-viewer-check.mjs` (the `Viewpoints` groups, the "Tour
  controls" steps that change mode or view), `scripts/slow-host-check.mjs`
  (`mode-tabs`, "Getting Free fly ready": keep both working).

**Out of scope.** The top row, More (T4), status sentences (T6), the guide.

**Acceptance.**
- Desktop 1280 × 800, scene with three modes and nine views: the row shows
  three modes, a rule and ‹ [picture] Arrival 1 / 9 ⌃ ›; › shows "From the
  water 2 / 9"; the view button opens nine cards with "From the water"
  outlined and centred.
- Choosing Walk, then a view in the reel: the visitor is carried there and
  Walk stays chosen.
- At 959 px "Mouse look" is not affected (T5) but the view name is cut at
  96 px; at 779 px unchosen modes show icons only and the view name is gone.
- Phone 390 × 844 in Walk: the row shows the three modes with Walk chosen,
  the pad and Jump/Crouch above the row, no two of them overlapping (add
  a bounding-box check to `mobile-viewer-check.mjs`; it has none today).
  Until T4 lands, the phone's row stays up.
- A scene that offers only Free fly: the row shows "Free fly" as a label, no
  views. Viewpoints only: label, rule, views.
- With collision still downloading (`slow-host-check.mjs`): the Free fly
  button pulses, its inner bar grows, the status says "Getting Free fly ready
  · n%", and Viewpoints stays chosen until ready. With reduced motion the
  button does not pulse.
- Settings → Movement has no mode buttons.

**Checks.** The four standard checks; `node scripts/scene-navigation-check.mjs`;
`node scripts/slow-host-check.mjs`; `node scripts/walk-controls-check.mjs`.

---

### T4. Phone top row and More; the guide keeps the rows; the bottom row goes down

**Objective.** The phone's top row is the scene pill and More; More holds
Home, Help, Settings and Enter VR; the rows stay during the guide; the
bottom row goes down when the visitor touches the scene and comes back from
its handle (README 5.1, 5.3, section 6; the owner's change, README 15).

**In scope.**
- `src/mobile-tour-controls.tsx` and `.css`: `compact-menu-button` becomes
  More (`more_horiz`, "More"); the Tour controls sheet becomes the More sheet
  (header with brand and tour title, Home, Help → `onHelp`, Settings, Enter
  VR when `onXR`, `TourFooter`; ✕ "Close"; modal; Esc; focus back to More).
  `data-guide="scenes"` on the scene pill, `data-guide="settings"` on More.
- `src/viewer.tsx`: render the phone rows while the guide is open (today
  `!guide` hides them); the guide sits above the bottom row (README 6); the
  caption hides while it is open.
- The bottom row goes down (README 5.3), phone layout only, in
  `src/navigation-dock.tsx` and `.css`:
  - the handle: a `<button>` after the row's `nav`, 36 × 56 (36 × 50 in
    landscape), "Movement and views", `aria-expanded`, `aria-controls` the
    row's `id`, `aria-describedby` a hidden "Now: {mode}" or "Getting
    {mode} ready"; up: `expand_more`; down: `expand_less` over the mode's
    icon, and while a mode waits that mode's icon with the pulse, the 2 px
    bar and `aria-busy`. It does not move: the row keeps its space when down;
  - down: the row gets `inert` and slides out by its height plus its bottom
    gap (0.22 s, `cubic-bezier(.4,0,1,1)`), then `visibility:hidden`; up:
    0.22 s, `cubic-bezier(.2,.8,.2,1)`; none of it under
    `prefers-reduced-motion`. The caption is hidden and the reel closed
    while down;
  - one state, `rowDown`, in `viewer.tsx` (or the dock): set true by a
    `pointerdown` whose `pointerType` is `touch` or `pen` on the canvas, a
    bubble, the pad or a pad button (`TouchPad` calls back), unless the
    guide is open or `document.activeElement` is in the row and matches
    `:focus-visible`; toggled by the handle; set false on each scene
    arrival (`onScene` / the end of loading) and when the guide opens. No
    timer. Mouse and keys never set it.
  - Remove nothing else: the top row, the pads' places, desktop are
    unchanged. There is no fading of the rows while a pad is held (the
    earlier plan's 35 % rule is dropped, not built).
- Scripts: `scripts/mobile-viewer-check.mjs`, `scripts/walk-controls-check.mjs`,
  `scripts/viewer-onboarding-check.mjs` use "Tour controls" and "Close tour
  controls"; change them to More / the scenes sheet / the dock.

**Out of scope.** Desktop. The settings dialog's contents.

**Acceptance.**
- Phone portrait and landscape: the top row has two buttons; each opens a
  different sheet; More lists Home, Help, Settings (and Enter VR in a
  headset browser) and nothing else.
- Guide open on a phone: both rows visible, the guide between them, the step
  "Find your next stop" outlines the scene pill.
- The bottom row, in `scripts/mobile-viewer-check.mjs`, in a context with
  `hasTouch: true` and `isMobile: true`, at 390 × 844 and at 844 × 390:
  - after the scene loads, the handle (`getByRole('button',{name:'Movement
    and views'})`) has `aria-expanded="true"` and the Walk button is
    visible;
  - `page.touchscreen.tap` on an empty part of the canvas: within 400 ms
    the handle says `false`, the row's `nav` is `inert` and its computed
    `visibility` is `hidden`, no `.view-caption` is visible, and the handle's
    box is inside the viewport, at least 36 × 44 (36 × 40 landscape), its
    bottom at least `env(safe-area-inset-bottom)` (10 px with none) above
    the bottom edge;
  - tap the handle: `true` again, Walk clickable, and the handle's box is
    where it was (±0.5 px);
  - a touch drag on the pad (`page.touchscreen` or CDP
    `Input.dispatchTouchEvent`): the row goes down, the pad's and the
    actions' boxes are the same before and after, and the top row's opacity
    stays 1 throughout (no fading);
  - keyboard: focus the handle, Enter → up, Shift+Tab lands in the row;
    then a `pointerdown` on the canvas leaves the row up;
  - choose another scene with the row down: on arrival the row is up;
  - with collision delayed (a `page.route` that holds the collider) and
    the row down after choosing Free fly: the handle has `aria-busy`, the
    status says "Getting Free fly ready", and when it is ready the handle
    shows Free fly and the row is still down;
  - with `reducedMotion: 'reduce'`, the row's computed `transition-duration`
    is `0s`;
  - at 690 × 700 with a mouse (no `hasTouch`): a mouse drag on the canvas
    leaves the row up; at 1280 × 800 there is no handle;
  - at 375 × 667 there are no ‹ › arrows and nothing overlaps.
- Safe areas: with the mockup's insets (top 47, bottom 34; landscape left 47,
  bottom 21) nothing of the rows, pads or sheets is inside an inset. The
  check has no notch today: add one (set the insets as CSS variables in a
  test page, or check on a real phone in T8).

**Checks.** The four standard checks; `node scripts/walk-controls-check.mjs`;
`node scripts/viewer-onboarding-check.mjs`; `node scripts/slow-host-check.mjs`
(the waiting state with the row down). Scripts that click a mode on a phone
after touching the scene must tap the handle first.

---

### T5. Desktop pointer group and help card

**Objective.** Bottom left: Mouse look and ?; ? opens "How to move";
bottom right: the mouse-look note; no Tour help at the top (README 4.5).
Builds on b35f26d.

**In scope.**
- New `src/pointer-help.tsx` (or rework `NavigationCoach` in
  `src/viewer-guide.tsx`): the group "Pointer and help" with Mouse look
  (Walk, Free fly; icon only under 960 px) and ? "Help" (`aria-expanded`);
  the help card (title "How to move · {mode}", `ControlHints`, "Show me
  around" → `openGuide`, ✕ "Close help", Esc). No ✕ on the group, no
  `movement-help-reopen` (settled: the owner dropped the ✕).
- The note while captured: "Mouse look Esc to free the cursor", no Release
  button; on the row's line from 1200 px, 70 px up under 1200 px.
- `src/viewer.tsx`: remove `IconButton icon="help" label="Tour help"` from
  `nav.viewer-tools`; mount the group where `NavigationCoach` is.
- `src/style.css`: replace the `.navigation-coach…`, `.movement-help-reopen`
  and `.mouse-captured-hint` rules (search by selector). Keep
  `.guide-practice-hint` working for the guide's "Try mouse look".
- Scripts: `scripts/viewer-onboarding-check.mjs` ("Tour help", "Show
  movement details", "Movement help"); `scripts/navigation-controls-check.mjs`
  ("Mouse look").

**Out of scope.** The hints' wording (T7). The phone (it has no pointer
group; Help is in More).

**Acceptance.**
- 1280 × 800 in Viewpoints: bottom left shows one 34 px ? button; in Walk,
  "Mouse look" and ?. The top right has Home and Settings only.
- ? opens the card above the group, not overlapping the bottom row; Esc
  closes it and focus returns to ?.
- Mouse look on at 1280 px: the note's box is on the bottom row's line at the
  right and does not intersect the row; at 1024 and 1199 px it sits above the
  row and does not intersect it.
- The guide's "Try mouse look" still works.

**Checks.** The four standard checks; `node scripts/navigation-controls-check.mjs`;
`node scripts/viewer-onboarding-check.mjs`.

---

### T6. Status line sentences

**Objective.** Plain sentences, the right icon, "Try again" where it helps,
no "Stop walking" (README section 7, Status line).

**In scope.**
- `src/runtime.ts`, `report`: let the page tell a refused navigation from
  information (for example a third `onStatus` argument, `'navigation'`, or
  sending `error` true for navigation with the page showing no Retry for
  it). When `!this.editing`, the visitor sentences of README section 7:
  "{Mode} isn’t available in this scene." for the three refusal messages,
  "There’s no room to stand here. …", "There’s no room to fly from here. …".
  Studio (`this.editing`) keeps today's sentences.
- A scene that fails: "Couldn’t open {scene}." to the page; the technical
  message to `console.warn`, as `loadCollision` does.
- `src/viewer.tsx`, the status block: warning icon for refusals and errors,
  clock for waiting; "Try again" (same action as today's Retry) only for a
  scene that failed; remove "Stop walking"; a refusal clears after 6 s or at
  the next mode change.
- Scripts that read the old words: `scripts/voxel-collision-runtime-check.mjs`
  (`/Walk is unavailable in this scene/`), `scripts/smoke.mjs` and
  `scripts/tour-directory-check.mjs` (`Retry`).

**Out of scope.** XR messages, loading phases, Studio's own status bar.

**Acceptance.**
- A visitor pressing Walk in a scene without collision: Walk does not become
  chosen; the status shows the warning icon and "Walk isn’t available in this
  scene."; it is gone 6 s later.
- The same in Studio's Preview keeps "Walk needs collision, and this scene
  has none." (author wording).
- A scene whose file is missing: "Couldn’t open {name}." with "Try again";
  pressing it loads the scene again; the console has the technical message.
- In Walk, "No clear position near this bubble." has no button beside it.

**Checks.** The four standard checks; `node scripts/voxel-collision-runtime-check.mjs`;
`node scripts/tour-directory-check.mjs`; `node scripts/smoke.mjs`.

---

### T7. Guide and hint wording

**Objective.** The guide and the hints name the controls where they now are
(README section 7, Guide and Movement hints).

**In scope.** `shared/onboarding.mjs` (`guideSteps`: steps 2, 3, 5 and 7, as
the table; seven steps, same targets and icons), `src/ui.tsx`
(`ControlHints`, and `ControlsHelp` where it repeats them),
`tests/onboarding.test.mjs` (still seven steps; add: step 5 desktop mentions
"top left", step 5 phone mentions "More", no step mentions "Tour controls").

**Out of scope.** The headset step and the wrist menu's "Tour help".

**Acceptance.** `guideSteps(mode, touch)` for all six combinations contains
no "Tour controls" and no "scene selector"; the help card's hints match the
table (the mockup's help card shows them).

**Checks.** `node --test tests/*.test.mjs`; `npx tsc --noEmit`;
`node scripts/viewer-onboarding-check.mjs`.

---

### T8. Documents, after-captures, real devices

**Objective.** The written help and tests match, and the design is seen on
real hardware.

**In scope.** On the real phones below, also the bottom row going down and
the handle (README 5.3 and its "Not verified" items, with VoiceOver and
TalkBack). `README.md` (the phone paragraph that names "Tour controls"),
`MANUAL_TESTS.md` (the phone section), `RELEASE_NOTES.md` (one entry for
#14 and #19); run `specs/navigation/current/capture.mjs` against the new
build with `NAV_CAPTURE_OUT=specs/navigation/after` and fix its selectors;
check on one real iPhone and one Android phone (portrait, landscape, notch,
the 16 px filter, sheets beside the browser's toolbars), and on Windows with
a real GPU at 1280 × 800 and 1920 × 1080; note the results in README
section 13 ("Not verified" becomes "Verified" where it was).

**Out of scope.** New features.

**Acceptance.** `after/` holds captures of the states in README section 6;
`MANUAL_TESTS.md` has steps for the scenes panel and sheet, the bottom row
(and, on a phone, its going down and the handle),
More, the pointer group; the real-device notes are committed.

**Checks.** The four standard checks; every script named above.
