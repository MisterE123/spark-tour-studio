# Visitor navigation: scenes, movement modes and views

Status: design, December 2026, reviewed by the owner (section 15: his
change to the phone's bottom row and his answers to the decisions, which win
over any earlier text here). Nothing here is implemented. Issues #14 (the scene selector) and #19 (the phone layout), with
#15, #16 and #17 (desktop pointer controls and help), which an engineer fixed
on `main` in b35f26d while this design was made; the design keeps those fixes
and goes one step further (section 4.5). The implementation plan is `plan.md`.

Everything sits beside this file and opens offline:

- `mockup.html`: the visitor viewer in five frames at once (desktop 1280 ×
  800, a narrow desktop window 820 × 640, phone portrait 390 × 844, small
  phone 320 × 568, phone landscape 844 × 390). Everything inside a frame can
  be clicked. The yellow bar at the top is not part of the design: it chooses
  the state, the number of scenes (1, 2, 3, 24, 40), which modes the scenes
  offer, whether scenes have previews, the appearance (glass shade and
  branding), the scene behind, reduced motion and reduced transparency, and
  whether the browser can enter VR.
- `src/`: the mockup's sources. `node specs/navigation/src/build.mjs` writes
  `mockup.html` from them with the viewer's own icon paths;
  `node specs/navigation/src/shots.mjs` renders `shots/` and checks the
  mockup (nothing leaves its frame, no label is cut off, the persistent
  pieces do not overlap, phone touch targets are at least 40 px and the
  bottom row's 44 px, safe areas are kept, the phone row and its handle
  agree) in 30 states × 5 frames and at 34 more window sizes × 15 states,
  then clicks through, including the phone row going down and coming back.
- `shots/`: renderings of the mockup, named `{state}-{frame}.jpg`.
- `current/`: the viewer as it was at 4ce1b2b (before b35f26d), from the
  built viewer with an invented tour, and `current/measurements.json`.
  `current/capture.mjs` makes them again.

Every name in the mockup and in the captures is invented (a coastal walk with
40 made-up places); the pictures are drawn by script.

## Summary

Today a visitor changes scene with a native drop-down of names
(`<select>`), and on a phone every control (scenes, movement modes, settings,
help, the list of views) lives in one long "Tour controls" sheet that both
buttons of the top row open. The movement modes are not on a phone's screen
at all.

The redesign, in one sentence per part:

1. **Scenes are cards with pictures.** The scene's name at the top left opens
   a panel (desktop) or sheet (phone) of 16:9 cards: picture, number, name,
   "You are here" on the current one. Above 12 scenes a "Find a scene" box
   appears. It replaces the `<select>`.
2. **Movement modes are one bottom row, on phones too.** One row holds the
   modes (icon and name) and, next to them, the views of this scene. It
   replaces the phone's mode buttons inside the sheet and the copy of the
   modes inside Settings. On desktop it stays on screen; on a phone it goes
   down when the visitor touches the scene and comes back from a handle that
   shows the current mode (5.3, the owner's change).
3. **Views are a stepper with a picture reel.** ‹ current view › in the row;
   the current view opens a reel of view cards above it. It replaces the
   desktop's sideways-scrolling row of every view and the phone's list of
   names.
4. **Help is one button at the bottom left.** On desktop: Mouse look (in Walk
   and Free fly) and ?, which opens "How to move" with "Show me around". The
   mouse-look note sits at the bottom right. The ? at the top right goes.
5. **The phone's top row is scene name and More.** More holds Home, Help,
   Settings and Enter VR, which are rarely needed.
6. **One status line** keeps today's sentences, in plain words, with "Try
   again" where trying again helps.

No tour has to be re-authored. Scene pictures come from what Studio already
stores; no field and no setting is added.

## 1. What exists today

Source lines are very long (whole components on one line). Search by
identifier. References are to `main` at daa32a8 unless a line says 4ce1b2b.

### Where things live

| What | Where |
| --- | --- |
| The visitor viewer, one component | `src/viewer.tsx`, `Viewer` |
| Desktop or phone layout | `src/mobile-tour-controls.tsx`, `useCompactViewer` with `compactQuery = '(max-width: 700px), (max-width: 1100px) and (max-height: 600px), (max-width: 1200px) and (any-pointer: coarse)'`. A window narrower than 700 px, or up to 1100 × 600, or a touch screen up to 1200 px wide, gets the phone layout |
| Desktop top row | `viewer.tsx`, `header.viewer-header`: `nav.viewer-scene-picker` (logo or scene icon, the brand name or tour title, a `<select>` of scene names with `aria-label` "Scenes") and `nav.viewer-tools` (Home, Tour help, Settings, Enter VR when `useImmersiveVR` says so) |
| Desktop bottom row | `viewer.tsx`, `div.viewer-bottom` → `.view-description` (the current view's `description`) and `nav.viewer-navigation-dock` "Scene movement" → `modes` (`div.mode-tabs`, group "Movement mode", one button per mode in `orderedModes(current.modes)`, `aria-pressed`, `aria-busy` while pending) and `div.viewpoints` (group "Viewpoints": one `button.tour-viewpoint` per `listedViewpoints(current)`, 34 × 22 thumbnail and name, shown only when the scene offers Viewpoints) |
| Mode names and icons | `src/tour-navigation.ts`: `modeName` (Viewpoints, Walk, Free fly), `modeIcon` (`photo`, `directions_walk`, `drone`), `modeOrder`, `tourSections` (Movement, Scenes, Viewpoints, Settings) |
| Status line | `viewer.tsx`, the `div.status` after the layout: an XR issue with Retry VR; else `status` from `rt.onStatus` with an `error` or `schedule` icon, "Stop walking" when `mode==='explore'` and it is not an error, "Retry" when it is; else, while `pending`, `'Getting '+modeName[pending.mode]+' ready · '+percent+'%'` |
| Waiting for a mode | `src/runtime.ts`: `setPreparing`, `announcePending` → `onPendingMode(mode, fraction)`: a mode that needs collision still downloading waits for it; the button gets `.pending` (`@keyframes mode-pending`, 0.8 s, `src/style.css`) |
| Visitor sentences | `src/runtime.ts`, `report(text, error, scope)`. Scene failure: `` `${s.name}: ${message}` `` with `error` true. Navigation refusals (scope `'navigation'`) are sent with `error` false, so they get the clock icon: "Walk is unavailable in this scene.", "Walk needs collision, and this scene has none.", "Navigation area: …", "No valid walking position nearby or at the walking start.", "Choose a view inside the navigable area before entering Free fly." |
| Settings | `viewer.tsx`, `dialog.viewer-settings-dialog` "Viewing settings": Movement (the same `modes` again, `{started&&modes}`, then speed and `MobileControlSetting` "Mobile controls"), Display, Audio, VR controls, Controls help |
| Guide | `src/viewer-guide.tsx`, `ViewerGuide`; steps in `shared/onboarding.mjs`, `guideSteps(mode, touch)`: seven steps, each with a `target` (`modes`, `mouse`, `scene`, `scenes`, `settings`) matched to `data-guide` for `.guide-highlight` |
| Desktop movement help | `viewer-guide.tsx`, `NavigationCoach`: Mouse look (Walk, Free fly), ? (expands `ControlHints` and "Show me around"), ✕ (dismisses; leaves `button.movement-help-reopen`). While the pointer is captured: `.mouse-captured-hint` "Mouse look Esc to free cursor" with a Release button. On `main` (b35f26d) the coach is at the bottom left (`left:18px; bottom:16px`), its explanation text is gone, the note is at the bottom right (`right:18px; bottom:16px`) and the reopen ? is centred. At 4ce1b2b (the captures) the coach sat at `top:99px` |
| Movement hints | `src/ui.tsx`, `ControlHints`, `ControlsHelp` |
| Phone layout | `src/mobile-tour-controls.tsx`, `MobileTourControls`, `src/mobile-tour-controls.css`: `nav.compact-viewer-header` with `button.compact-scene-name` ("Scenes: {name}", opens the sheet) and `button.compact-menu-button` ("Tour controls", ☰ `menu` icon, opens the same sheet); `div.compact-viewer-bottom` with `nav.compact-view-switcher` (‹ "Choose viewpoint" ›, only in Viewpoints); the sheet `section.mobile-tour-menu` "Tour controls": Home, close, a `<select>` of scenes, Movement (mode buttons), Settings, Tour help, Enter VR, Viewpoints (names only), `TourFooter` |
| Touch movement | `src/ui.tsx`, `TouchPad`: the pad (`.touch-pad`, "Touch movement pad") and `TouchAction` buttons Jump and Crouch (Walk) or Fly up and Fly down (Free fly); shown when `useMobileControls().enabled` and the mode is not Viewpoints |
| Title screen directory | `src/tour-directory.tsx`, `TourDirectory`: "Choose a scene", search, filters All / Scenes / Views / Bubbles, rows with thumbnails. On the title screen only; not changed here |
| Scene loading screen | `src/scene-loading.tsx`, `SceneLoading`: cover, "NEXT DESTINATION", name, phase, progress bar |
| Story of a view | `src/viewpoint-story.tsx`, "About this view" at the top right (`.viewpoint-story-open`) |
| Bubble page | `src/ui.tsx`, `ContentModal` |
| Icons | `src/material-symbols.ts` (paths), `src/icons.tsx` (`Icon`, `IconButton`), `src/icons.css`: `button .material-icon{margin-inline-end:.4em}` (the cause of #17), `.icon-button` cancels it |
| Glass and colours | `src/style.css` `:root`: `--glass`, `--glass-strong`, `--panel`, `--control` `rgba(255,255,255,.08)`, `--border` `rgba(255,255,255,.28)`, `--muted` `#dedede`, `--shine`, `--blur` `blur(20px) saturate(1.1)`. `glassVariables(project.appearance)` (`shared/appearance.mjs`) sets the first three on `main.viewer` from one number. `@media(prefers-reduced-transparency:reduce)` makes the bars `#333` without blur. `@media(prefers-reduced-motion:reduce)` stops the pending pulse and the loading track's animation |

### What a scene has (`shared/project.mjs`)

| Field | Meaning for navigation |
| --- | --- |
| `name` | Any string; the only thing the selector shows today |
| `thumbnail`, `thumbnailMode` | `'custom'`: `thumbnail` is an image path or URL the author picked. `'starting-view'` (or no mode and no `thumbnail`): the picture of the entry view. `sceneThumbnail(scene)` in `shared/viewpoints.mjs` resolves the two; Studio's Scene tab → "Scene thumbnail" sets them |
| `entry` | The view a visitor arrives at |
| `walkStart` | Where Walk starts |
| `modes` | Any of `jumps` (Viewpoints), `explore` (Walk), `fly` (Free fly); `newScene` gives `['jumps','fly']` |
| `viewpoints[]` | `id`, `name`, `position`, `rotation`, optional `thumbnail` (a JPEG, PNG or WebP data URL of at most 300,000 characters; Studio captures 320 × 180, `thumbnail()` in `runtime.ts`, when a view is shown in the editor without one, `onViewpointThumbnail` in `editor.tsx`, and drops it when the view moves), `description` (up to 4,000 characters), `listed` (false hides it from lists; it stays an entry point), `type` (photosphere, orbit, slider), `extendedDescription` (the story) |
| `collider` | The collision file; Walk and Free fly wait for it (`pendingMode`) |

The project has `title`, `description`, `cover`, `startScene`, `branding`
(`name`, `logo`, `favicon`, `footer`, `themeColor` which only sets the
browser's `theme-color` meta, `showStudioCredit`, …) and `appearance`, whose
only field is `glassShade` (0 to 1, default 0.26). Nothing else styles the
viewer.

The headset's wrist menu (`src/wrist-navigation.ts`) already shows scenes with
`sceneThumbnail`; it is designed separately (#20, #21) and is not changed
here.

### Today, measured (4ce1b2b, `current/measurements.json`)

| | Desktop 1440 × 900 | Desktop 1024 × 700 | Phone 390 × 844 | Phone 844 × 390 |
| --- | --- | --- | --- | --- |
| Scene control | `<select>` in a 180 × 54 box | same | name button 174 × 44 | same |
| Modes on screen | 3 buttons in the dock | same | none while walking | none |
| Views on screen | 9 views need 1,014 px; 604 px are shown, the rest scroll sideways | same | ‹ name › 262 × 52, in Viewpoints only | 262 × 48 |
| Tour controls sheet | | | 370 × 804, content 772 px in a 733 px scroll | 410 × 370, 772 px in 299 |
| View rows with pictures | 9 of 9 | | 0 of 9 | 0 of 9 |

| Desktop, Walk | Phone, Tour controls open | Phone landscape, Tour controls open |
| --- | --- | --- |
| ![](current/desktop-1440-walk-coach-open.png) | ![](current/phone-portrait-menu.png) | ![](current/phone-landscape-menu.png) |

## 2. What is wrong

Each point can be seen in the captures or read in the code named.

1. **The scene selector is a bare `<select>`** (`viewer-scene-picker`,
   `measurements.json`: `sceneSelectIsNative`). Names only, in the
   operating system's own list, although every scene has a picture
   (`sceneThumbnail`). With 40 scenes it is a long list of words. (#14)
2. **On a phone, scenes, modes, settings, help and views share one sheet**
   (`MobileTourControls`): 772 px of content in a 733 px scroll in portrait,
   in a 299 px scroll in landscape, so in landscape the views start below
   the fold. Changing mode takes two taps; changing scene is a `<select>`
   inside a sheet. (#19)
3. **Both buttons of the phone's top row open the same sheet**: the scene
   name ("Scenes: …") and ☰ ("Tour controls").
4. **No movement modes on a phone's screen** (`modeControlsOnScreenWhileWalking:
   0`). A visitor walking cannot see how they are moving or switch.
5. **Phone views are names without pictures** (`viewRowHasImage: 0`), and
   the ‹ › switcher exists only in Viewpoints. In Walk or Free fly the views
   are inside the sheet, and choosing one switches to Viewpoints (`onView` in
   `viewer.tsx`), while on desktop the same choice keeps the mode and carries
   the visitor there (`jumpInMovement` in `runtime.ts`).
6. **The desktop views row hides most views.** It is one row of every view
   in a 900 px dock (`.viewer-bottom`); at 1440 px 604 of 1,014 px show, with
   no sign that more are there.
7. **The modes are shown twice on desktop**: in the dock and again in
   Settings → Movement (`{started&&modes}`).
8. **Two help buttons do different things.** "Tour help" at the top right
   opens the guide; the coach's ? expands the movement hints. After ✕ the
   coach becomes a third button, "Show movement help". (#15, #17)
9. **The mouse-look note carries a button nobody can press.** While the
   pointer is locked, "Release" cannot be clicked; Esc is the way out. On
   `main` the note sits at `right:18px; bottom:16px`, in the dock's row: at
   1024 px the 900 px dock reaches x = 962 and the note starts near x = 720,
   so the two overlap (the dock is dimmed then, but still drawn). (#16)
10. **The status line's sentences.** A refused mode gets the clock icon
    (navigation reports are sent with `error` false), so "Walk is unavailable
    in this scene." looks like waiting. In Walk, every sentence that is not an
    error gets "Stop walking" next to it, including "No clear position near
    this bubble.". A scene that fails shows its technical message
    (`` `${s.name}: ${message}` ``). Some visitor sentences use author words:
    "Walk needs collision, and this scene has none.", "Navigation area: …",
    "the navigable area".
11. **On a phone the guide hides the controls it explains**
    (`MobileTourControls` is not rendered while `guide` is true), and
    nothing on the phone carries `data-guide="scenes"`, so "Find your next
    stop" highlights nothing.

## 3. Principles

- **What a visitor needs often is on screen; the rest is one tap away.**
  Modes and views: always on desktop; on a phone one tap on the handle,
  which always shows the current mode (5.3). Scenes: one tap. Home, Help, Settings, VR: one
  tap (desktop: always, at the top right).
- **Each button does one thing**, and one thing has one button.
- **Pictures where there are pictures.** Every scene and view picture that
  the tour already has is shown; nothing new is asked of the author.
- **Same parts, same places, desktop and phone.** Scene name top left; modes
  and views bottom centre; tools top right (phone: More).
- **The scene stays the larger part.** Panels open over it and close by
  choosing, by Esc, by tapping outside, or by ✕.
- **Plain words.** Visitors read "view", "scene", "isn’t available"; never
  "collision", "navigation area" or "viewpoint" outside the mode's name.
- **Replace, do not add.** No new setting; the changes remove a `<select>`,
  a copy of the modes, a help button, a dismiss button and a sheet.

## 4. Desktop layout

![Desktop, Viewpoints](shots/viewpoints-desktop.jpg)

### 4.1 Persistent controls

| Control | Place | Content |
| --- | --- | --- |
| Scene button | Top left, 18 px from the edges, at least 54 px tall, at most `min(52%, 380px)` wide | Brand logo (at most 56 × 32) or the scene icon; a small line with the brand name, else the tour title; the scene name; a chevron that turns over while the panel is open. Names that do not fit end in "…" |
| Tour tools | Top right | Home, Settings, and "Enter VR" with its label when the browser can enter VR. No help button |
| Status line | Centred, 8 px below the top row, at most 560 px | One sentence; see 4.3 and section 6 |
| About this view | Top right, below the tools | Unchanged (`ViewpointStory`) |
| Caption | Bottom centre, above the row | The current view's `description`, as today, at most 590 px and 100 px tall, scrolls |
| Bottom row | Bottom centre, 16 px up, 46 px tall | Modes │ views (4.3, 4.4) |
| Pointer and help | Bottom left, same height as the row | Mouse look (Walk and Free fly), ? (4.5) |
| Mouse-look note | Bottom right, only while the pointer is captured | 4.5 |

| Window width | What changes |
| --- | --- |
| 1200 px and over | Everything as above |
| under 1200 | The mouse-look note rises above the bottom row (70 px up) so it can never meet the row |
| under 960 | "Mouse look" shows its icon only; the view name in the row is cut at 96 px |
| under 780 | Modes that are not chosen show their icon only (the name is the tooltip and the label); the view name in the row is hidden, leaving its picture and "2 / 9" |
| the phone rule | Unchanged, `compactQuery`: under 700 px, or up to 1100 × 600, or a touch screen up to 1200 px wide, is the phone layout (section 5) |

### 4.2 Scenes

| 3 scenes | 2 scenes | 40 scenes, some without a picture |
| --- | --- | --- |
| ![](shots/scenes-3-desktop.jpg) | ![](shots/scenes-2-desktop.jpg) | ![](shots/scenes-40-some-missing-desktop.jpg) |

The scene button opens a panel hanging from it, 8 px below the top row.

- **Header**: a small line (brand name · tour title, or the tour title),
  "Scenes" and the count ("24"; while filtering, "4 of 24"), the filter (from
  13 scenes), ✕.
- **Cards**: 200 px wide, 16:9 (112 px tall), 10 px apart, in
  `min(3, number of scenes)` columns, so the panel is 438 px wide for two
  scenes and 648 px for three or more. The picture fills the card
  (`object-fit: cover`). On it: the scene's number (1-based, the tour's order)
  in a dark pill at the top left; on the current scene a white "You are here"
  pill at the top right and a white 2 px outline; the name at the bottom on a
  dark gradient, up to two lines, then "…".
- **No picture**: the card shows the scene icon (`image_arrow_up`, 34 px) on
  a light gradient over the glass, and the name as usual. See section 9 for
  where pictures come from; with the fall-backs there, this is a scene none
  of whose views has ever been shown in Studio.
- **Height**: the panel ends 18 px above the window's bottom edge; the cards
  scroll inside it, the header stays. At 1280 × 800 that is five rows.
- **Opening** scrolls the current card to the middle and focuses it.
  **Choosing** the current scene closes the panel; choosing another closes
  it and shows the loading screen. **Closing**: ✕, Esc, the scene button
  again, or a click on the scene. Focus returns to the scene button.
- **Hover** (pointers that hover): the card's edge brightens and its picture
  grows 4 % over 0.2 s.
- **Filter** ("Find a scene"): from 13 scenes; matches anywhere in the name,
  ignoring case, as the visitor types; the count says "4 of 24"; nothing
  found reads "No scene has that name.". It is cleared when the panel closes.
  Up to twelve scenes (four rows of three) are read at a glance; past that,
  typing a few letters is quicker than scrolling.
- **Keyboard**: Tab reaches the filter, ✕ and then the cards. On a card the
  arrow keys move one card (left, right) or one row (up, down), Home and End
  go to the first and last, Enter or Space chooses. In the real viewer the
  panel follows the scene button in the tab order (in the mockup it comes
  after the tools; see section 11).
- **Screen readers**: the scene button is "Scenes. You are in Boat shed, 3 of
  24", `aria-haspopup="dialog"`, `aria-expanded`. The panel is a
  non-modal `role="dialog"` named "Scenes". The cards are a list of buttons
  named "Boat shed, scene 3 of 24", with ", you are here" and
  `aria-current="true"` on the current one. Pictures have empty `alt`. The
  count is a polite live region while filtering.
- **One scene**: no panel. The top-left box shows logo, small line and name
  without a chevron and is not a button.
- **Two scenes**: two columns, no filter.
- **Forty scenes**: filter, five rows visible, numbers to keep one's place;
  a long name takes two lines
  ("Lifeboat station and the old slipway beside it").

### 4.3 Movement modes

The left part of the bottom row: one toggle button per mode the scene offers,
in today's order (Viewpoints, Walk, Free fly), icon and name, the chosen one
filled. Group "Movement mode", `aria-pressed`, as today.

| Case | What the row shows |
| --- | --- |
| Three or two modes | The buttons |
| One mode | Its icon and name, not a button (`one-mode-desktop.jpg`) |
| Getting ready | The chosen mode's button pulses (opacity 1 ↔ 0.55, 0.8 s) and carries a 2 px bar of the download inside its lower edge; `aria-busy`. The previous mode stays chosen until it is ready. The status line says "Getting Free fly ready · 42%" (unchanged). Choosing Viewpoints, or the same mode again, stops waiting |
| Not available | The button stays; pressing it leaves the mode as it was and the status line says "Walk isn’t available in this scene." with the warning icon, until the visitor does something else or for 6 s |
| Another scene | The mode carries over if the scene offers it, else the scene's first mode (today's `preferredMode`) |

| Waiting | Walk not available | One mode |
| --- | --- | --- |
| ![](shots/waiting-desktop.jpg) | ![](shots/walk-unavailable-desktop.jpg) | ![](shots/one-mode-desktop.jpg) |

### 4.4 Views of the current scene

The right part of the bottom row, after a thin rule, only when the scene
offers Viewpoints and has listed views (today's rule, `listedViewpoints`).

- **Stepper**: ‹, the current view (34 × 22 picture, name, "2 / 9", a chevron),
  ›. ‹ and › go to the previous and next view and wrap around. With one view
  there are no arrows.
- **Away from a view** (Walk, Free fly, or after looking around in a way that
  leaves it): the button shows the view icon, "Views" and the number of views
  ("9"); › goes to the first view, ‹ to the last.
- **Choosing a view keeps the mode.** In Walk or Free fly the visitor is
  carried there and goes on walking or flying (today's desktop behaviour);
  the phone changes to match. Settled by the owner (section 15).
- **The reel**: the current-view button opens a strip of view cards above
  the row (128 px wide, 16:9, picture and name, the current one outlined), at
  most 900 px wide, scrolling sideways with snap, the current card in the
  middle. Choosing a card goes there and leaves the reel open; the view
  button, Esc, or another scene closes it. Group "All views"; each card
  "Go to view: Under the arch", `aria-pressed` on the current one; the view
  button is "View 2 of 9: From the water. Show all views" (or "Hide all
  views"), `aria-expanded`.

| Views open | Walk with views | Narrow window, 820 px |
| --- | --- | --- |
| ![](shots/views-open-desktop.jpg) | ![](shots/walk-desktop.jpg) | ![](shots/walk-narrow.jpg) |

### 4.5 Pointer controls, help and mouse look (#15, #16, #17)

`main` (b35f26d) already moved the coach to the bottom left, dropped its
explanation text, moved the mouse-look note to the bottom right and centred
the reopen ?. This design keeps those places and simplifies what is there:

- **Bottom left, one group "Pointer and help"**, the bottom row's height:
  "Mouse look" (Walk and Free fly only; icon only under 960 px) and ? "Help".
  There is no ✕: the group is two small buttons and stays. With no ✕ there is
  no "Show movement help" button, so #17 cannot come back.
- **? opens "How to move · Walk"** above the group, 360 px wide: the hints for
  the current mode (section 7), then "Show me around", which starts the
  guide. ✕, Esc or ? again close it. It replaces the coach's expanded part
  and the top-right "Tour help".
- **Mouse look**: while the pointer is captured the note "Mouse look Esc to
  free the cursor" sits at the bottom right on the row's line (from 1200 px)
  or just above it (under 1200 px), and the top row, the bottom row and the
  group drop to 30 % and stop taking clicks, as today. There is no Release
  button.

| Help open in Walk | Mouse look on |
| --- | --- |
| ![](shots/help-walk-desktop.jpg) | ![](shots/moving-desktop.jpg) |

## 5. Phone layout

Used where `compactQuery` matches; unchanged. Touch targets are at least 44 px
in the bottom row and its handle (40 px in landscape) and at least 40 px
elsewhere. The bottom row does not stay on screen: section 5.3.

| Portrait | Scenes | Walking | Small phone, 320 px |
| --- | --- | --- | --- |
| ![](shots/viewpoints-portrait.jpg) | ![](shots/scenes-24-portrait.jpg) | ![](shots/walk-portrait.jpg) | ![](shots/walk-small.jpg) |

### 5.1 Portrait

| Control | Place | Content |
| --- | --- | --- |
| Scene button | Top left, a 44 px pill | Logo (at most 28 × 24) or scene icon, scene name, chevron; no small line. Opens **Scenes**, nothing else |
| More | Top right, 44 px round, ••• (`more_horiz`) | Opens **More** |
| Status line | Centred, 8 px below the top row | As desktop; its button is 40 px tall |
| Caption | Above the bottom row | The view's name in bold, then its description, at most 64 px tall (the row has no room for the name) |
| Bottom row | Bottom centre, 56 px tall, with its handle 4 px to its right (the two are centred together) | Modes as icon over name, 46 px tall, at least 52 px wide; a rule; ‹, "2 / 9 Views", › (36 × 46 arrows). One mode: its icon and name, not a button. Up on arriving in a scene; goes down on a touch on the scene (5.3) |
| Handle | The row's right end, 36 × 56, glass like the row; it does not move when the row goes down | Up: a down chevron. Down: an up chevron over the current mode's icon. "Movement and views", `aria-expanded` (5.3) |
| Touch pad and actions | Walk and Free fly, when touch controls are on: pad 82 px at the bottom left, Jump and Crouch (Walk) or Up and Down (Free fly) at the bottom right, both 14 px above the row's line | Unchanged in behaviour. They stay in place whether the row is up or down |

**Scenes sheet**: rises from the bottom edge over a light shade, up to the
top row; header as desktop with a 44 px ✕; "Find a scene" (from 13 scenes)
in its own row, 16 px text so phones do not zoom; cards in two columns (three
from 560 px wide), same card as desktop. Modal: focus stays inside, Esc or a
tap on the shade closes it, focus returns to the scene button.

**More sheet**: from the bottom edge: the tour's brand and title, then
Home, Help (starts the guide, as "Tour help" does today), Settings, Enter VR
(when available), each 48 px tall, then `TourFooter`. "More", modal, ✕
"Close".

**Thumb reach**: modes, views and the pads are in the bottom 130 px. Scenes
and More are at the top, used less often, and their sheets put their choices
in the lower half.

**Safe areas** (`env(safe-area-inset-*)`, the page already sets
`viewport-fit=cover`): the top row keeps `max(10px, inset-top)` from the top,
the bottom row and pads `max(10px, inset-bottom)` from the bottom, both
`max(12px, inset-left/right)` from the sides; sheets `max(8px, …)`.

**Narrow phones**: the row and its handle need 362 px, so under 380 px wide
‹ and › leave the bottom row (the views button remains and opens the reel;
this was under 360 px before the handle); under 360 px the mode buttons
also narrow to 48 px.

**While moving**: nothing fades any more (the owner's change replaced it).
The touch that starts moving or looking puts the bottom row down (5.3); the
top row stays as it is. The pads are hidden while the reel, a sheet,
Settings or the guide is open.

### 5.2 Landscape

| Viewpoints | Scenes | Moving |
| --- | --- | --- |
| ![](shots/viewpoints-landscape.jpg) | ![](shots/scenes-24-landscape.jpg) | ![](shots/moving-landscape.jpg) |

- Top row and bottom row as in portrait; the bottom row is 50 px, its
  buttons 40 px.
- The pad and the actions sit at the bottom corners beside the row
  (16 px up), not above it. The handle is at the row's right end, as in
  portrait; under 640 px wide ‹ and › leave so the row and the handle clear
  the pad and the actions.
- **Scenes** is a panel along the left edge, `min(440px, 58%)` wide, full
  height, three columns, filter in the header (150 px); it slides in from the
  left.
- **More** is a 300 px panel at the right.
- The guide sits at the top right and scrolls if the window is short.
- With the reel open the caption is hidden.

### 5.3 The bottom row goes down, and comes back when tapped

The owner's change (section 15): "for the navigation design on cell phones,
lets have the bottom bar move down so its out of the way and come back when
tapped". It applies to the phone layout, portrait and landscape, and wins
over anything earlier in this document that says the phone's row is always
on screen.

| First arrival, row up | Row down, Walk | Row down, small phone | Row down, landscape |
| --- | --- | --- | --- |
| ![](shots/arrival-portrait.jpg) | ![](shots/row-down-portrait.jpg) | ![](shots/row-down-small.jpg) | ![](shots/moving-landscape.jpg) |

| Waiting, row down | Waiting, landscape | First arrival, landscape | Row up in Walk |
| --- | --- | --- | --- |
| ![](shots/row-down-waiting-portrait.jpg) | ![](shots/row-down-waiting-landscape.jpg) | ![](shots/arrival-landscape.jpg) | ![](shots/walk-portrait.jpg) |

The rule in one line: **up when a scene opens, down when the visitor touches
the scene, up again from the handle.** Only the visitor's own actions move
it.

| Question | Rule | Why |
| --- | --- | --- |
| What stays visible | The **handle**: one button, 36 × 56 (36 × 50 in landscape), glass like the row, at the row's right end. Up, it shows a down chevron. Down, the row slides out below the screen but keeps its place, so the handle stays exactly where it was and shows an up chevron over the current mode's icon | One button in one place for both directions: the thumb that sent the row away finds it again, and nothing moves under it. The mode icon keeps "how am I moving" on screen (problem 4 of section 2). It sits on the row's line, which already keeps `max(10px, inset-bottom)` from the bottom edge, so it is clear of the home indicator (34 px on the mockup's iPhone, 21 px in landscape) and of the side insets |
| What brings it back | A tap on the handle (Enter or Space on it). Arriving in a scene. Opening the guide. Nothing else: **not** a tap on empty scene | A tap on the scene already means something: in Walk it walks there, on a bubble it opens the story, a drag looks around. If that tap also raised the row, one tap would do two things; if the first tap only raised the row, it would swallow the visitor's walk or story. "Empty" scene cannot be told from ground the visitor means to walk to |
| When it goes down | When a touch (pointer type touch or pen) starts on the scene, a bubble, the pad or a pad button. No timer. The handle also puts it down | It leaves at the moment the visitor starts moving or looking, which is what "out of the way" is for, and never while they are reading it; a timer would move something the visitor did not touch. Mouse and keys never lower it, so a narrow desktop window that gets the phone layout keeps its row unless the handle is pressed |
| First arrival in a tour | Up, as on every arrival, until the first touch on the scene; the visitor then sees it slide down into the handle | The row is the first thing a new visitor sees, with every mode named, and the slide shows where it went. No extra hint, no setting. Each new scene brings it up again because its modes and views may differ (scene 2 of the mockup tour offers Free fly only); the owner may prefer otherwise (section 12) |
| A mode getting ready | The row stays where it is. Down, the handle shows the waiting mode's icon pulsing (0.8 s, as the mode button) with the 2 px download bar inside its lower edge, `aria-busy`; the status line at the top still says "Getting Free fly ready · 42%". When the mode is ready the handle shows it; the row does not come up by itself | The sentence at the top already tells the visitor; nothing moves that the visitor did not move |
| A refusal | "Walk isn’t available in this scene." follows a press on a mode, so the row is up and stays up until the next touch on the scene | |
| A scene that failed, loading | Row and handle hidden, as the row was before; "Try again" is in the status line | |
| Touch pads | Stay where they are, row up or down. Pressing the pad or a pad button puts the row down. **The rows no longer fade while a pad is held**: this replaces that rule | A control must not move under a thumb that is on it; the space freed below the pads is scene |
| Caption and reel | Go down with the row; the reel closes. They come back with it (the reel closed) | They belong to the row; a caption floating alone would be the clutter the change removes |
| Scenes, More, Settings, a bubble's page | They cover the bottom as before; the row's state is kept | |
| Guide | Opening it brings the row up; the row stays up while it is open (the guide points at it) and afterwards until the next touch on the scene | |
| Top row | Unchanged: scene name and More stay | The owner asked about the bottom bar |
| Desktop | Unchanged: the row stays, there is no handle, mouse look still dims the controls (4.5) | The row is not under a thumb, the screen has room, and the owner asked about phones |

**Accessibility.**

- The handle is a `<button>` named "Movement and views", with
  `aria-expanded` (true while the row is up) and `aria-controls` naming the
  row (`nav` "Movement and views"), and described (`aria-describedby`) by
  "Now: Walk" or "Getting Free fly ready". It follows the row in the
  document, so Shift+Tab from it reaches the views and the modes. Activating
  it keeps focus on it.
- Down, the row is `inert` and, once the slide ends, `visibility: hidden`:
  Tab and a screen reader's swipe never land on a hidden button, and the
  handle is always in their order where the row was.
- The row never goes down by itself while a control in it has keyboard
  focus (`:focus-visible`), and no key lowers it. A tap that focuses a
  button by touch is not keyboard focus, so the next touch on the scene
  still lowers the row.
- Keyboard and screen-reader users therefore always have the row or, one
  activation away, the handle; the row is never removed from the page.

**Motion.** Down: the row slides by its own height plus its bottom gap and
fades, 0.22 s, `cubic-bezier(.4,0,1,1)` (it accelerates away). Up: the same
distance back, 0.22 s, `cubic-bezier(.2,.8,.2,1)` (the sheets' curve; it
settles). The handle's icons change at once. Reduced motion: no slide and
no fade; the row is there or not, and the handle's waiting pulse stops (at
70 %, as the mode button).

## 6. States

| State | Desktop | Phone | Rendering |
| --- | --- | --- | --- |
| Loading a scene | Today's loading screen (`SceneLoading`, unchanged; #24 owns its progress); the top row stays, showing the destination, so the visitor can choose again | Same | `loading-*.jpg` |
| A scene failed | Status line "Couldn’t open Boat shed." with "Try again", which loads it again (today's Retry). The bottom row is hidden; scene button and tools work | Same, 40 px button; no handle either | `error-*.jpg` |
| One scene | Scene box is not a button | Scene pill is not a button; More as usual | `one-scene-*.jpg` |
| One mode | Mode shown, not a button; views as usual | Same | `one-mode-*.jpg`, `viewpoints-only-desktop.jpg` |
| One mode and no views | The row shows only that mode's name; with views, the name, the rule and the views | Same | `one-mode-*.jpg` |
| Walk not available | 4.3 | Same | `walk-unavailable-*.jpg` |
| Getting a mode ready | 4.3 | Same, bar inside the mode button; with the row down, inside the handle (5.3) | `waiting-*.jpg`, `row-down-waiting-*.jpg` |
| Guide open | At the top left under the scene button (unchanged), highlighting what it describes; bottom row visible | Above the bottom row; opening it brings the row up and it stays up; both rows are highlighted in turn; caption hidden meanwhile | `guide-*.jpg` |
| Help open | 4.5 | Help is in More and starts the guide | `help-*.jpg` |
| Settings open | Today's dialog without the mode buttons | Today's sheet without them | `settings-*.jpg` |
| A bubble's page open | Unchanged; the rows stay behind its shade | Unchanged; both rows and the handle hidden while it is open, as today. The tap on the bubble put the row down, so it is down afterwards | `page-*.jpg` |
| Mouse look | 4.5 | — | `moving-desktop.jpg` |
| First arrival | Unchanged | Row up until the first touch on the scene (5.3) | `arrival-*.jpg` (with a note for the reader) |
| Row down | — | 5.3: handle at the row's end, caption and reel gone, pads in place | `row-down-*.jpg` |
| Pad held | — | The row is down (the touch on the pad put it there); nothing fades | `moving-portrait.jpg`, `moving-landscape.jpg` |
| Headset browser | "Enter VR" in the tools | "Enter VR" in More | `fly-*.jpg` |
| Back from VR | Unchanged ("Resume VR") | Unchanged | |

The settings renderings carry a dashed note on what was removed; it is a note
for the reader, not part of the design.

## 7. Wording

"Was" is today's text (`main`, daa32a8). Studio-only sentences (the same
runtime with `editing` true) are not changed.

### Top row and sheets

| Where | Text | Was |
| --- | --- | --- |
| Scene button, label | Scenes. You are in {scene}, {n} of {total} | Scenes (the `<select>`); phone: Scenes: {scene} |
| Scenes panel | Scenes · {total} · {shown} of {total} | (none) |
| Scenes panel, small line | {brand} · {tour title}, or {tour title} | (none) |
| Filter | Find a scene | (none) |
| Filter, nothing found | No scene has that name. | (none) |
| Close | Close scenes | (none) |
| Card | {scene}, scene {n} of {total}[, you are here]; pill: You are here | (option text) |
| Desktop tools | Home · Settings · Enter VR | Home · Tour help · Settings · Enter VR |
| Phone, top right | More (•••) | Tour controls (☰) |
| More sheet | Home · Help · Settings · Enter VR; ✕ Close | Tour controls: Home, ✕ Close tour controls, Scenes, Movement, Settings, Tour help, Enter VR, Viewpoints |

### Bottom row

| Where | Text | Was |
| --- | --- | --- |
| Row, label | Movement and views | Scene movement |
| Modes | Viewpoints · Walk · Free fly; group: Movement mode | same |
| Views group | Views | Viewpoints |
| Arrows | Previous view · Next view | Previous viewpoint · Next viewpoint (phone) |
| View button | {name} · {n} / {total}; away from a view: Views · {total}; label: View {n} of {total}: {name}. Show all views / Hide all views | Choose viewpoint (phone) |
| Phone, visible | {n} / {total} over Views | {name} {n} / {total} |
| Reel | All views; card: Go to view: {name} | Go to View: {name} (tooltip) |
| Touch actions | Jump · Crouch; Up · Down (labels Fly up · Fly down) | Jump · Crouch · Fly up · Fly down |
| Phone, handle | Movement and views (`aria-expanded`); description: Now: {mode} · Getting {mode} ready; tooltip: Movement and views | (none) |

### Pointer controls and help (desktop)

| Where | Text | Was |
| --- | --- | --- |
| Group | Pointer and help | Movement help |
| Buttons | Mouse look · Help (?) | Mouse look · Show movement details / Hide movement details · Dismiss movement help · Show movement help |
| Help card | How to move · {mode}; Close help; Show me around | (the coach's detail) |
| Mouse-look note | Mouse look [Esc] to free the cursor | Mouse look [Esc] to free cursor [Release] |

### Movement hints (help card; `ControlHints`)

| Hint | Text | Was |
| --- | --- | --- |
| Look around [Drag] | Drag the scene to look. | [Left drag] Drag the scene with the cursor free. |
| Mouse look [Esc] | Mouse look lets the mouse turn your view. Esc frees the cursor. | Choose Mouse look to capture. Escape frees the cursor. |
| Change your view | Use the arrows beside the view’s name, or open Views to see them all. | Choose a named view below to glide there. |
| Walk [W A S D / ↑ ← ↓ →] | Click the ground to walk there. | You can also click the ground to walk there. |
| Fly [W A S D / ↑ ← ↓ →] | Let go to stop. | Move through the scene: Release the controls to stop. |
| Jump and crouch [Space · Shift] | Space or E jumps. Hold Shift or Q to crouch. | Jump / crouch [Space / E · Shift / Q] Space or E jumps; hold Shift or Q to crouch. |
| Up and down [Space · Shift] | Space or E rises. Shift or Q descends. | Rise / descend: Space or E rises; Shift or Q descends. |
| Pan [Right drag] | Slide the view sideways or up and down. | Slide the view sideways or vertically. |
| Open a story | Click a bubble. (phone: Tap) | Click a bubble. Scroll inside to see the full story. |

`ControlsHelp` on the title screen and in Settings uses the same hints.

### Status line

| When | Text | Was |
| --- | --- | --- |
| Waiting for a mode | Getting {mode} ready · {n}% | same |
| A scene failed | Couldn’t open {scene}. [Try again] | {scene}: {technical message} [Retry] |
| A mode refused for a visitor (no collision, collision failed, Walk off) | {Mode} isn’t available in this scene. | Walk is unavailable in this scene. · Walk needs collision, and this scene has none. · Navigation area: {message} |
| Nowhere to stand | There’s no room to stand here. Choose a view, then try Walk again. | No valid walking position nearby or at the walking start. |
| Nowhere to fly from | There’s no room to fly from here. Choose a view, then try Free fly again. | Choose a view inside the navigable area before entering Free fly. |
| Any sentence in Walk | (no button) | [Stop walking] |
| Others (bubble, VR, loading phases) | unchanged | |

The technical message of a failed scene goes to the console, where
`runtime.ts` already writes its warnings.

### Guide (`guideSteps`)

The guide keeps its seven steps, targets and icons. Only sentences that name
a control that moved change; the mockup shows the result.

| Step | New text | Was |
| --- | --- | --- |
| 2, desktop, Walk / Free fly | … For continuous mouse look, choose Mouse look at the bottom left. … | … choose Mouse look. … |
| 3, desktop, Viewpoints | Use the arrows beside the view’s name below, or open Views to pick one, and glide there. Drag the scene to look around. Some views let you orbit a point or slide along a surface. | Select a named view below to glide there. Drag the scene … |
| 3, phone, Viewpoints | Drag the scene to explore this view. Use the view arrows, or tap Views to see them all. Some views let you orbit a point or slide along a surface. | … Use the view arrows or open Tour controls to choose another saved view. … |
| 5, desktop | The scene’s name at the top left opens every scene in the tour, each with a picture. Views, at the bottom, lists this scene’s saved views. Home returns to the searchable overview. | Use the scene selector above to explore another part of the tour. Saved views below offer easy ways to move around. Home returns to the searchable overview. |
| 5, phone | Tap the scene’s name at the top to see every scene, each with a picture. Views, at the bottom, lists this scene’s saved views. Home is under More. | Tap the scene name at the top to choose another scene. Tour controls also contains saved views and Home. |
| 7, desktop | … You can reopen this guide from Help (?) at the bottom left at any time. | … You can reopen this guide with Help at any time. |
| 7, phone | Open More for Settings, display quality, audio, touch controls and Enter VR. Help there reopens this guide. | Open Tour controls for Settings, display quality, audio, touch controls and Enter VR. Tour help reopens this guide. |

Settings: the Movement section keeps "Movement speed" and "Mobile controls";
only the mode buttons leave it. The headset's wrist menu keeps "Tour help"
(#20, #21).

## 8. Motion and theming

### What moves

| What | How | Reduced motion |
| --- | --- | --- |
| Scenes panel (desktop) | Fades in and drops 6 px, 0.14 s | Appears |
| Scenes and More sheets (phone) | Rise from the bottom edge, 0.22 s, `cubic-bezier(.2,.8,.2,1)`; landscape Scenes slides from the left, landscape More fades | Appear |
| Shade, reel, help card | Fade / rise 10 px, 0.14 s | Appear |
| Chevrons | Turn over, 0.15 s | Instant |
| Card hover | Picture grows 4 %, 0.2 s | None |
| Pending mode | Pulse 0.8 s; bar grows 0.35 s | No pulse, the button at 70 % |
| Desktop rows during mouse look | Opacity 0.2 s | Instant |
| Phone bottom row down / up | Slides out by its height and fades, 0.22 s, `cubic-bezier(.4,0,1,1)`; back 0.22 s, `cubic-bezier(.2,.8,.2,1)`; hidden at the end (5.3) | No slide, no fade: there or not |
| Handle while a mode waits | Pulse 0.8 s, as the mode button | No pulse, at 70 % |

Nothing else animates; the scene itself is never covered by motion.

### What is coloured by what

Only `glassVariables(project.appearance)` and branding change the look; no
new appearance setting.

| Surface | Uses |
| --- | --- |
| Top row, bottom row, pointer group, status, caption, panels, sheets, help card, guide, reel | `--glass-strong` with `--blur`, `--border`, `--shine` |
| Buttons inside them | transparent; hover `rgba(255,255,255,.18)`; chosen `#ffffff2d` with `--border` |
| Card | its picture; name on a black gradient (`rgba(0,0,0,.42)` to `.78`); number on `rgba(0,0,0,.5)`. Independent of the glass, so names read on any picture and any shade |
| Current scene, current view | white 2 px outline and the white "You are here" pill |
| Card without a picture | `--glass-strong` under a light gradient |
| Text | `#f5f5f5`, secondary `--muted`, with today's text shadow |
| Focus | 2 px white outline, 3 px off |
| Reduced transparency | every glass surface `#333`, no blur (extends today's rule to the new parts) |

| Dark glass at dusk | Clear glass, bright haze | Reduced transparency |
| --- | --- | --- |
| ![](shots/dark-glass-dusk-desktop.jpg) | ![](shots/clear-glass-haze-scenes-desktop.jpg) | ![](shots/reduced-transparency-desktop.jpg) |

## 9. Existing tours and Studio

**Nothing needs re-authoring.** The design reads only what tours already
have: scene `name`, `thumbnail`, `thumbnailMode`, `entry`, `modes`,
`viewpoints` (`name`, `thumbnail`, `description`, `listed`), branding and
`appearance`. No field is added or changed; older tours open the same.

**Scene pictures, with no new chore.** One shared helper,
`scenePreview(scene)` in `shared/viewpoints.mjs`, returns the first of:

1. `sceneThumbnail(scene)`: the author's custom picture, or the entry view's
   captured picture (today's rule; the title screen, the loading screen and
   the headset already use it);
2. the picture of the first listed view that has one (new: covers a custom
   mode with no image chosen, and an entry view that was moved after its
   picture was taken);
3. nothing: the card shows the scene icon.

Studio already captures a 320 × 180 picture of every view it shows that has
none (`onViewpointThumbnail`), so a scene opened once in Studio has a
picture. Studio needs no change. The only scenes without one are those never
opened in Studio since import; the author sees the icon card in Preview and
can open the scene, or pick a picture in Scene → Scene thumbnail, as today.

**Cost.** View pictures are data URLs inside `tour.json`, already downloaded.
Custom scene pictures are files; the cards load them lazily
(`loading="lazy"`, `decoding="async"`), so a 40-scene tour fetches only what
is scrolled into view.

## 10. Where the separately designed pieces attach

| Issue | Attaches |
| --- | --- |
| #20 VR home environment | "Enter VR" (desktop tools, phone More) is unchanged; nothing in this design is drawn in a headset |
| #21 Stereo preview cards | Can use `scenePreview(scene)` for the same picture per scene that the 2D cards show; the card's content (picture, number, name, current) is a reasonable model |
| #23 "Downloading detail" indicator | Not the status line (that is for sentences to read). The free place is the top row: desktop between the scene button and the tools, phone between the scene pill and More. It hides while a panel or sheet is open, and dims with the rows during mouse look on desktop; on a phone it stays where it is when the bottom row goes down |
| #24 Progress bars on loading screens | The loading screen is unchanged by this design; #24 owns its bar. The mode button's inner bar (4.3) is this design's and should look like #24's |

## 11. The mockup

What it shows and does not:

- Frames are drawn side by side, so its width rules are container queries
  where the viewer uses media queries. Values are the same.
- A frame cannot lock the pointer: clicking the scene ends mouse look as
  well as Esc.
- Its tab order puts the scenes panel after the tools (it is drawn after
  the top row); the viewer should put it right after the scene button.
- The status line's "Try again" fails nothing: the scene loads again.
- "Home", "Enter VR" and "About this view" show a yellow note instead of
  acting; they are unchanged.
- In the mockup's tour, scene 2 offers Free fly only, scene 4 Viewpoints
  only, scene 5 Walk and Free fly without views; "collision still
  downloading" makes Walk and Free fly wait the first time in each scene.
- In the phone frames every pointer counts as a touch, so a mouse press on
  the scene, a bubble or the pad puts the row down. The viewer counts only
  touch and pen. The narrow desktop frame is the desktop layout and has no
  handle.
- The first-arrival state carries a dashed note for the reader; it goes
  when the row goes down.

Fixed while writing this document (commits ff22ca9 and a7f81f6): the guide
showed three invented steps instead of today's seven, had no Previous button
and covered the view caption on phones; the help card had lost the Pan hint
and the arrow keys; the settings row was called "Touch controls" (it is
"Mobile controls"); the narrow desktop frame was 820 × 600, which the
viewer's own rule shows as the phone layout, so it is now 820 × 640, and the
desktop sizes in the checks that were 600 px tall or less were raised.
`shots.mjs` now also checks the guide against the rows, the caption and the
status line.

## 12. Decisions for the owner

Decisions 1 to 5 of the first review are settled as recommended (section
15). The change to the phone's bottom row leaves one open:

1. **Does each new scene bring the phone's bottom row up?** Recommended:
   yes; the new scene's modes and views may differ, and the visitor's first
   touch puts it down again. Other: only the first scene of a visit; after
   that the row stays as the visitor left it. Either is one line in T4.

## 13. Verification

The built viewer ran in headless Chrome under software rendering with invented tours: `scripts/mobile-viewer-check.mjs`, `scripts/slow-host-check.mjs` and `scripts/voxel-collision-runtime-check.mjs` exercise scene and view selection, focus, pointer lock, collision waiting, refusal and retry, and the phone row with emulated touch and simulated safe-area insets. `after/` holds the captures of the states in section 6, made with `current/capture.mjs` from the integrated branch `claude/nav-integration` on Linux (software rendering, emulated phones). The outside agent reports a run on Windows with an NVIDIA GPU at 1280 × 800 and 1920 × 1080; those captures were not published and that run is not repeated here. See [the implementation report](implementation-report.md).

### Not verified on hardware or with visitors

- Real phones: safe areas, the 16 px filter text against iOS zoom, the
  sheet's rise next to the browser's own toolbars, `100dvh`, touch on the
  pad while a sheet animates. The mockup draws a notch and a home bar from
  fixed insets.
- Screen readers. The roles and names are set in the mockup and were read
  back with Playwright, but no screen reader was used.
- Real scan pictures on the cards, and 320 × 180 pictures at 200 px on a
  2× screen (they will look a little soft).
- Tours with more than 40 scenes; long names in other scripts.
- Windows high-contrast mode.
- The hover zoom and the sheet animations on slow phones.
- Whether 6 s is right for "isn’t available".
- The phone row going down (5.3) on real phones: whether visitors find the
  handle and read the slide as "it went there"; whether 36 px is wide
  enough for a thumb at the screen's right edge; iOS Safari's and Android
  Chrome's pointer type for touch and pen; the handle beside Android's
  gesture bar (inset 0, so 10 px from the edge); the 0.22 s slide on a slow
  phone.
- VoiceOver and TalkBack with the row down: whether a double-tap on the
  scene reaches the page as a touch (it would lower the row; the handle is
  then the next item) and how the handle's expanded state is announced.

## 14. Awkward

- **The scene button is at the top of a phone**, away from the thumb. It
  stays there because it names where the visitor is; the sheet it opens
  puts the cards low.
- **Clear glass on a bright scene**: at `glassShade` 0 the small line over
  the scene name is faint (`shots/clear-glass-haze-desktop.jpg`). That is
  today's glass; the design does not add a floor to it.
- **On desktop the scenes panel covers the left of the bottom row** when it
  is tall; the row shows beside it. Closing is one click on the scene.
- **"Views" and "Viewpoints".** The mode keeps its name; the list is called
  Views. A visitor in Viewpoints sees both words in one row.
- **The mode's inner bar** and the status line say the same thing, the
  percent twice in different forms.
- **Choosing a view keeps the reel open**, which suits browsing but leaves
  the strip over the scene until closed.
- **Phone guide**: steps that highlight a control inside More (6, 7)
  highlight the ••• button, not the item.
- **The handle is not centred.** It stays at the row's right end so that it
  never moves; down, it sits at the bottom right (in portrait Walk, under
  Crouch) and in landscape right of centre.
- **The caption goes with the row.** In Viewpoints the visitor's first drag
  hides the view's name and the author's line about it; one tap brings them
  back.
- **The arrows leave earlier.** 360–379 px phones (many Android phones, the
  375 px iPhones) lose ‹ › to make room for the handle; the views button
  and the reel remain. At 390 px the row and the handle use 362 of 366 px.
- **Stepping through views on a phone** now takes a tap on the handle after
  every look around, because looking puts the row down.

## 15. Owner review

December 2026. This section records the owner's review of the mockup and
**wins over any earlier text in this document** where they differ.

**His change, in his words:** "for the navigation design on cell phones,
lets have the bottom bar move down so its out of the way and come back when
tapped".

Carried through as section 5.3: on phones (the compact layout, portrait and
landscape) the bottom row is up when a scene opens, goes down when a touch
starts on the scene, a bubble or the pad, and comes back from a handle at
its right end that stays in place and shows the current mode. This replaces
the earlier rule that the rows fade to 35 % while a pad is held, and the
earlier statement that the modes are always on a phone's screen. Desktop is
unchanged. Consequences elsewhere: the ‹ › arrows leave under 380 px
instead of 360 px; landscape under 640 px also drops them; the caption and
the reel go down with the row; the guide brings the row up; plan task T4
owns the behaviour.

**His answers to the decisions** ("otherwise defaults are fine"): decisions
1 to 5 of the first review are settled as recommended:

1. Choosing a view while walking or flying keeps the mode and carries the
   visitor there (desktop today; the phone changes).
2. The scene cards follow the glass shade and the branding (logo, name),
   with white for the current scene; the brand's `themeColor` is not used.
3. Home is inside More on phones.
4. The ✕ on the bottom-left pointer group is dropped (and with it the
   reopen ?).
5. The welcome screen's "Start exploring" drop-down stays as it is for now.

The one decision this change opens is in section 12.

### Owner's answer to the last open decision (3 December 2026)

Every new scene brings the phone's bottom row up again (the recommended
option). No decision remains open.
