# Collision panel and area visuals: implementation plan

The design is `README.md` in this folder; read it first. Its wording table
(section 5) is the source for every string, and its tables in section 4 for
every colour, width and opacity. `mockup.html` and `visuals.html` show the
intended result; `src/visuals.js` is a working reference for the geometry
(outline, edge and inner parts, fence, frame, handle placement), written for
WebGL and not to be copied as it stands.

Nine tasks, each for one engineer. Decisions 1 to 7 at the end of the README
are assumed to go as recommended; a task that depends on one says so.

```
T1 rule ──► T2 dimming
T3 outline maths ──► T4 drawing ──► T5 handles and picking ──┐
T6 runtime facts and walk test ──────────────────────────────┼──► T7 panel ──► T8 plan view
T1 ─────────────────────────────────────────────────────────┘        └──────► T9 help, tests, notes
```

T1, T3 and T6 can start at once and do not touch the same lines.

## Working in this repository

- Source lines are very long (whole functions on one line). Search by
  identifier; print with `grep -o`, `cut -c` or a short script.
- Unit tests: `npm test` (`node --test tests/*.test.mjs`). Types:
  `npx tsc --noEmit`. Bundle: `npx vite build`.
- Electron checks need the bundle first and, on Linux, a display:
  `xvfb-run -a node scripts/<name>.mjs`. They use a software WebGPU adapter
  (`--enable-unsafe-webgpu --enable-unsafe-swiftshader
  --use-webgpu-adapter=swiftshader --ignore-gpu-blocklist`).
  `scripts/voxel-collision-editor-check.mjs` is the pattern to follow.
- Pictures of the Studio's collision tab at 5 m, 37 m and 188 m:
  `xvfb-run -a -s "-screen 0 1700x2400x24" node specs/collision/panel/current/capture.mjs`.
  It writes into `specs/collision/panel/current/`; use it for before and
  after pictures, and do not commit over the "before" set (write the "after"
  set to another folder by changing `out`).
- Volumes are in scene-local coordinates. World is
  `sceneMatrix(scene.transform)` applied to them (`shared/collision-selection.mjs`).
  A scene scales by one factor, so a ball stays a ball. Sizes shown to the
  author are world metres (`size × transform.scale`), as the panel does today.
- Owner's rules: replace rather than add; defaults over settings; plain words.

---

## T1 · One rule for the area: inside any Area shape, inside no Left-out shape

Needs decision 1.

**Objective.** Make the result independent of the order of shapes, everywhere
the rule is written, and provide the test that tells whether a stored area
would have come out differently under the old rule.

**Files in scope.**
- `shared/collision-selection.mjs`: `compileSelection`, `selectionStatements`,
  `selectionTextureStatements`; new export `orderMattered(volumes)`.
- `src/rendering/radix/sog/sh.ts`: the loop in `tinted`.
- `tests/collision-selection.test.mjs`; `tests/voxel-generation.test.mjs` only
  if a case there relied on order.

**Details.**
- In each of the four places keep two flags while walking the shapes, "in an
  add shape" and "in a remove shape", and select when the first is set and the
  second is not.
- `orderMattered(volumes)` returns the ids of add shapes that come after a
  remove shape they may overlap. "May overlap" is a conservative test of each
  shape's bounding sphere (ball radius; half the box diagonal); false
  positives are acceptable, false negatives are not.
- The stored array and the texture layout (`selectionTextureData`) do not
  change.

**Acceptance.**
- A point inside add A, remove R and add B (in that order, all overlapping) is
  not selected. Every permutation of a set of shapes selects the same points
  (test with a few hundred random points and three or four shapes).
- The generated GLSL and the TSL loop give the same answer as
  `compileSelection` for the cases above (the existing test "selection texture
  preserves rotated, ordered ball and box operations" is rewritten for the new
  rule and renamed).
- `orderMattered` returns `[]` for add, add, remove; returns B's id for add,
  remove, add where B meets R; returns `[]` where B is far from R.
- `viewpointSeed`, `selectLeafRows` and the worker need no change and their
  tests pass.

**Checks.** `npm test`; `npx tsc --noEmit`; `node scripts/voxel-collision-check.mjs`;
`npx vite build && xvfb-run -a node scripts/voxel-collision-editor-check.mjs`.

---

## T2 · Dim what is outside the area instead of greening what is inside

Needs decision 2. After T1 (same lines).

**Objective.** While the collision tab is open, splats in the area keep their
colours and splats outside are dimmed and greyed.

**Files in scope.** `shared/collision-selection.mjs` (last statement of
`selectionStatements` and `selectionTextureStatements`),
`src/rendering/radix/sog/sh.ts` (`tinted`), `tests/collision-selection.test.mjs`.

**Details.** For a Gaussian not in the area:
`rgb = mix(vec3(luma), rgb, 0.2) * 0.5 + vec3(0.015, 0.03, 0.05)` with
`luma = dot(rgb, vec3(0.2126, 0.7152, 0.0722))`. With no shapes
(`selection.count == 0`) nothing changes; check that the loop is skipped in
that case so an empty area does not dim the whole scene. Apply it at the same
point in the colour pipeline as the present tint.

**Acceptance.**
- With the 37 m setup of `capture.mjs`: inside the area the scene's colours
  equal those with the tab closed (compare a pixel on the paving); outside
  they are darker and less saturated.
- Opening the tab on a scene without shapes changes no pixel.
- The dimming follows a dragged shape at least every 100 ms, as the tint does
  (`lastSelectionTint` in `src/runtime.ts`).
- Leaving the tab restores the scene (`releaseTint`).

**Checks.** `npm test`; build; run `capture.mjs medium` and compare with
`shots/visuals-medium-outside-proposed.jpg` and `…-inside-proposed.jpg`.

---

## T3 · Outline geometry, as a pure module with tests

**Objective.** Everything the drawing and the panel need to know about the
shapes, without Three's renderer, the DOM or the runtime.

**Files in scope.** New `shared/collision-outline.mjs`, new
`tests/collision-outline.test.mjs`. `three` maths classes may be imported, as
`shared/collision-selection.mjs` does.

**Exports.** All positions returned are world positions.

| Function | Returns |
| --- | --- |
| `groundLevel(scene, volumes, capsule)` | World height of the feet at the view `viewpointSeed` would pick (`eye.y − capsule.height`), or `null` when no view is inside the area |
| `floorOutline(volume, transform, level)` | `{points, centre, grounded}`: the closed polygon where the shape crosses `level`. A box gives 3 to 6 points (4 when upright); a ball gives a circle of 48 to 192 points. When the shape does not reach `level`, or `level` is `null`: the box's lowest face, or the ball's level great circle, and `grounded:false`. A box whose bottom is exactly at `level` counts as grounded (use a level kept 1 cm inside the box) |
| `classifyOutline(outline, inArea, size)` | `{edge, inner}` as lists of segments. Each outline side is cut into pieces no longer than `size / 90`; a piece is `edge` when `inArea` differs 2 mm × size either side of its middle. `inArea` takes world coordinates |
| `frameSegments(volume, transform, level)` | A box's 12 edges, or a ball's two upright great circles, cut off below `level` when the shape is grounded |
| `handlePlacement(volume, transform, outline, focus)` | For a box, six `{axis, sign, position, normal}`: a side wall's handle on that wall's ground line at the point nearest `focus`, kept a tenth of the wall's length from its ends; top and bottom above and below that point. Plus `turn: {position, outward}` at the outline corner nearest `camera`. For a ball one `{position}` on its outline towards `focus` |
| `shapeName(volume, scale)` | `Box · 37 × 25 m` (local X × Z in world metres, rounded; one decimal under 10 m) or `Ball · 14 m across` |
| `areaAcross(volumes, transform)` | Widest horizontal side of `selectionWorldBounds`, for "39 m across" |
| `newShape(type, operation, point, distance, transform, id)` | A shape standing on `point` (scene-local), reaching 1 m (world) below it, sized `clamp(distance × 0.3, 2, 120)` world metres across; a box is `max(4, 0.4 × width)` high and upright in the world (`rotation` set to the inverse of the scene's rotation); a ball has half that width as radius and its centre on the ground |
| `turnOf(volume, transform)`, `withTurn(volume, transform, radians)`, `isTilted(volume, transform)` | The box's turn about the world's vertical, a copy with a new turn, and whether its own vertical axis is more than 0.5° off the world's |
| `duplicateOffset(volume, transform, right)` | A copy moved a quarter of its width along `right` (world, levelled) |

**Acceptance.** Unit tests for: an upright box crossing the level (a rectangle
at that height, corners right to 1 mm); a tilted box (a polygon of 3 to 6
points, all at the level); a ball (radius `sqrt(r² − d²)`); shapes above the
level (`grounded:false`); two overlapping boxes (the parts of each outline
inside the other are `inner`, the union's outline is `edge`); a left-out box
inside an area box (its whole outline is `edge`); a left-out box outside the
area (all `inner`); names at 5 m, 37 m and 186 m; `newShape` at 3 m and 900 m
distance and in a scene with `transform = {rotation:[Math.PI,.6,0], scale:2}`
(the box's world axes are upright, its world size is as specified);
`handlePlacement` with `focus` inside and far outside the box. A scene
transform with rotation and scale is used in at least half the cases.

**Checks.** `npm test`; `npx tsc --noEmit`.

---

## T4 · Draw the area: ground line, fence, frame, walking start

After T3. Uses T1's rule through `compileSelection`.

**Objective.** Replace what `CollisionSelectionLayer` draws for the shapes with
the elements of README section 4. Handles, gizmo and click picking stay as
they are in this task.

**Files in scope.** `src/collision-selection.ts`; `src/runtime.ts` (where the
layer is created, mounted, rebuilt and sized: `collisionSelection`,
`mountHandles`, `refreshCollisionSelection`, the frame loop line that calls
`sizeHandles`); `tests/collision-selection.test.mjs`.

**Details.**
- Draw in world space in the overlay scene (the way `mountHandles` already
  puts the handles there), from T3's functions.
- Wide lines: `LineSegments2` from `three/addons/lines/webgpu/LineSegments2.js`
  with `Line2NodeMaterial` (the Studio uses `WebGPURenderer`; the WebGL
  `LineMaterial` will not work). Dashes for the inner parts. Confirm they draw
  through `withOverlay` / `drawWithTransparentList` in `src/runtime.ts`, on
  WebGPU and on the WebGL fallback of that renderer.
- Batch: one object each for edge casing, edge core, inner dashes, frames and
  fences across all unselected shapes (colour per segment), and one set for
  the selected shape. Not one object per shape.
- Frame fade: opacity from full at the shape's nearest point to 30 % at its
  farthest, computed in the vertex stage from per-segment centre and radius.
- Fence: 1.2 m high, two bands (ground to 30 % of the height falls from full
  to 30 % of the opacity, the rest to zero), both sides, no depth test.
- Rebuild only when shapes, selection, hover or ground level change; during a
  drag at most every 100 ms.
- Keep a mesh per shape for the present click picking, drawn with nothing
  visible. T5 removes it.
- Walking start: gold ring of 0.35 m radius at ground level and a post 1.7 m
  high; amber when `inside` is false. The layer gets
  `setStart(position | null, inside)`; the runtime calls it from the scene's
  walking start.
- While "Show collision" is on (`colliderVisible`), unselected shapes show the
  ground line only.
- Nothing of this is drawn in visitor preview or in a headset.

**Acceptance.**
- Pictures from `capture.mjs` at the three sizes, outside and inside, show:
  no latitude grid on balls, no bottom rectangle under the ground, a cased
  ground line with a fence, dashes where a shape's outline changes nothing,
  coral rims on left-out shapes inside the area, the walking start marker.
  Side by side with `shots/visuals-*-proposed.jpg` they read the same.
- On the pale paving of the stand-in scene the ground line is plainly visible
  (casing), and on the dark grass too (core).
- With 30 shapes the layer adds at most 14 draw calls
  (`renderer.info.render.calls` with and without the tab open).
- A rebuild for 128 shapes takes under 50 ms on the development machine
  (time it in the check).
- Disposal: opening and closing the tab twenty times leaves
  `renderer.info.memory.geometries` where it started.
- Existing tests about tint target and handle placement still pass or are
  rewritten for the new structure; none is deleted without a replacement.

**Checks.** `npm test`; `npx tsc --noEmit`; build; `capture.mjs`; a new
`scripts/collision-area-visuals-check.mjs` that opens the 37 m project,
asserts the draw-call and timing limits above and saves two pictures.

---

## T5 · Handles, picking and hover; no Move, Rotate and Scale modes

After T4.

**Objective.** The selected shape always shows arrows, wall handles and (for a
box) one turn handle; a ball has one size handle. Clicks pick by outline.

**Files in scope.** `src/collision-selection.ts`; `src/runtime.ts`
(`startWall`, `click`, `attachGizmo`, `setCollisionSelection`,
`refreshCollisionSelection`, the `mouseUp` / `objectChange` listeners of the
gizmo, `sizeHandles`); `shared/box-walls.mjs` (add `resizeBall(volume, point)`
and use T3's `withTurn`); `tests/collision-selection.test.mjs` and a test for
the new `box-walls` function.

**Details.**
- Handles are camera-facing discs: white, rim `#0b1614`, a dot for walls and
  size, a turning arrow for turn. 18 px for the nearest, `18 × nearest /
  distance` for the others, kept within 12 to 22 px, 1.3 times larger under
  the pointer. The pick radius is at least 14 px.
- Placement from T3's `handlePlacement`, with `focus` the point where the
  view's centre ray meets ground level (the point under the camera when it
  looks above the horizon or the hit is more than 2,000 m away). Recompute
  when the camera moves; hold still during a drag.
- A wall handle drags as today (single-axis arrow of `TransformControls`,
  `resizeBoxWall`). The size handle of a ball does the same along the line
  from the centre and sets the radius. The turn handle attaches the gizmo in
  rotate mode with only the vertical ring shown and writes the turn.
- Under 180 px across on screen the selected shape shows its arrows only.
- While a wall handle is under the pointer or dragged, fill that wall at 16 %.
- `setCollisionHover(id)` on the runtime: the hovered shape gets the
  "pointed at" weights and a 12 % fill of its footprint.
- Click picking: the shape whose ground outline passes within 10 px of the
  pointer, nearest first; otherwise the smallest shape whose footprint is
  under the pointer's ground point. Remove the picking meshes of T4.
- `setCollisionSelection(sceneId, volumes, selected)`: drop the `mode`
  argument. Until T7 lands the old panel still passes it; keep accepting and
  ignoring a fourth argument.
- No handle uses mint or coral.

**Acceptance.**
- Dragging a wall handle moves that wall and leaves the opposite one where it
  was (existing behaviour, test kept). Dragging a ball's handle changes only
  its radius. Dragging the turn handle changes only the turn; position and
  size are equal before and after to 1e-6.
- Each drag is one undo step.
- From inside the 188 m ball of the capture setup, with the camera at eye
  height looking at the ground 30 m ahead, the size handle is on screen.
  From inside the 37 m box, the handle of the wall ahead is on screen.
- In the 188 m setup seen from outside, clicking the small left-out ball
  selects it (today it selects the big ball).
- With the selected shape 100 px across, only the arrows are shown.
- Keyboard: Escape still cancels a placement; nothing else changes.

**Checks.** `npm test`; `npx tsc --noEmit`; build;
`xvfb-run -a node scripts/authoring-movement-check.mjs` (update it where it
relied on modes); extend `scripts/collision-area-visuals-check.mjs` with the
three drags and the two clicks above, driven by real pointer events.

---

## T6 · Runtime: what the collision is, whether it still matches, walk test

Independent of T1 to T5.

**Objective.** Give the panel the facts and actions it lacks.

**Files in scope.** `shared/voxel-collision-load.mjs` (`loadVoxelCollision`
result), `shared/voxel-generation.mjs` (new pure functions, `voxelSummary`),
`src/runtime.ts`, `tests/voxel-generation.test.mjs`,
`tests/voxel-collision-load.test.mjs`,
`scripts/voxel-collision-runtime-check.mjs` where it asserts the summary.

**Details.**
- `loadVoxelCollision` also returns the file's `studio` block and the byte
  sizes of both files. The runtime keeps them with `loadedCollision` and
  exposes `collisionInfo: {voxelSize, bytes, studio} | undefined`.
- `collisionChanges(studio, scene, navigation)` in
  `shared/voxel-generation.mjs`: `{area, settings}`. `area` is true when the
  shapes that would be used now (`selectionVolumes`) differ from
  `studio.volumes` in a way that matters: compare the two lists as sets of
  shapes without ids (position, rotation, size, type, operation, to 1e-6),
  ignoring order. `settings` is true when options, capsule height or the
  starting point (`viewpointSeed`, to 1 mm) differ. A missing `studio` block
  gives `{area:false, settings:false}`.
- `voxelSummary(stats)`: `5 cm voxels (automatic) · 688 kB · 26 s`, without
  the Gaussian count. Add `collisionFacts({voxelSize, bytes, automatic?})`
  for the same line without time, used after reopening.
- `walkTest()`: in Edit, enter Walk from the walking start even when the
  scene's `modes` do not include it; `stopWalkTest()` returns to the mode
  before. Use `setMode('explore', true, true)` with the `modes` test skipped
  for this call only. A refusal reports the runtime's own message.
- `frameCollisionArea({above})`: put the camera where it sees every shape
  (`selectionWorldBounds`), from straight above when `above` is true, else
  from its present direction.
- `onCollisionPlace(point, type, operation, distance)`: add the distance from
  the camera to the placed point.
- `walkingStart(): {position, inside} | undefined` for the marker of T4 and
  the panel's warning, using `compileSelection` on the view's local position.
- The stale notice that `setCollisionState` sends to the status bar stays
  until T7 shows the state in the panel; T7 removes it.

**Acceptance.**
- Unit tests: `collisionChanges` for an unchanged scene (both false), a moved
  shape (area), a reordered list (neither), a changed opacity threshold
  (settings), a changed walking height (settings), a walking start moved by
  2 cm (settings), a file without `studio` (both false). `voxelSummary`
  matches the new line; the large-file warning is unchanged.
- In the Electron check, after generating: `collisionInfo` gives the voxel
  size and the two file sizes; after reopening the project it gives the same.
- `walkTest()` on a scene whose `modes` are `['jumps','fly']` puts the walker
  on the floor at the walking start (`walker.collision` set, feet height
  equal to the floor); `stopWalkTest()` restores Free fly. A visitor (not
  editing) is still refused Walk in that scene.
- `frameCollisionArea({above:true})` leaves every shape's world box inside
  the view frustum.

**Checks.** `npm test`; `npx tsc --noEmit`; build;
`xvfb-run -a node scripts/voxel-collision-editor-check.mjs` (its summary
pattern changes); `xvfb-run -a node scripts/voxel-collision-runtime-check.mjs`.

---

## T7 · The panel

After T1, T3, T5 and T6. Needs decisions 3, 4, 6 and 7.

**Objective.** Replace `CollisionEditor` with the panel of `mockup.html`:
status, Area, Generate, Check.

**Files in scope.**
- `src/collision-editor.tsx`, `src/collision-editor.css` (rewritten).
- `src/editor.tsx`: tab label "Collision"; Tools entry "Set up collision";
  the "Show collision" checkbox and the "SCENE COLLISION" heading leave the
  tab's top and `showWire` / `setShowWire` are passed to the panel; the
  job's `bounds` callback adds an Area box to `volumes` (new id, selected)
  instead of writing `bounds`; `duplicate` uses T3's `duplicateOffset`;
  callbacks for `scene.walkStart` and `scene.modes`; the two "no scene" and
  "preview" lines.
- `src/collision-job.ts`: estimate texts ("Measuring the scene…", "A box now
  surrounds the scene. Check it, then generate.").
- `src/runtime.ts`: remove the status-bar notice in `setCollisionState`
  (the panel shows it), subscribe the panel to `onCollisionState`.
- Scripts that name the old controls and must pass again:
  `scripts/voxel-collision-editor-check.mjs`,
  `scripts/authoring-movement-check.mjs`, `scripts/xr-polish-check.mjs`,
  `scripts/editor-warmup-check.mjs`, `scripts/collision-editor-check.mjs`
  (it opens a `.rad` scene; find out whether it still runs before spending
  time on it, and say so in the hand-over if it is dead).

**Details.**
- Structure, states and every string: README sections 3 and 5 and the eleven
  states of `mockup.html`. Use the Studio's own classes and components
  (`Field`, `Vector`, `Button`, `IconButton`, `.segmented`, `.muted`,
  `.eyebrow`, `details`); icons from `src/material-symbols.ts`.
- The status box reads `runtime.collisionState`, `collisionMessage`,
  `collisionInfo`, the job's snapshot and `collisionChanges`.
- Groups: rows are buttons with `aria-pressed`; hovering or focusing a row
  calls `setCollisionHover`. The two lists share one scrolling box above
  220 px. Selected-row actions: `frameCollisionSelection`, duplicate, delete.
- The switch writes `operation`. "Size and position" shows Centre, Size or
  Radius, and Turn (`turnOf` / `withTurn`); a tilted box shows the note and
  "Stand upright" instead of Turn.
- "+ Box" / "+ Ball" and the two "Draw" buttons start a placement
  (`pickCollisionShape`); `onCollisionPlace` builds the shape with `newShape`.
  The hint is shown in the panel and over the scene.
- "Use the whole scene" starts the estimate job.
- A project with `scope:'entire'`: show `bounds` as the one Area shape; on
  the first edit write `scope:'selected'` and `volumes:[that box with a new
  id]`. Never write `scope:'entire'` or `bounds`.
- The order notice appears once per scene per session when
  `orderMattered(volumes)` is not empty.
- Walking start menu writes `scene.walkStart`; warning from
  `runtime.walkingStart()`.
- Generate: label, reason line and forecast per the wording table; progress
  and Cancel replace the button while this scene's job runs; a failure stays
  above the button.
- Options: the present three controls and hints inside a closed `details`
  whose summary names the values; open by default only when a value differs
  from the default.
- Check: Show collision with its key, "Walk from the walking start" /
  "Stop walking" (`walkTest`, `stopWalkTest`), "Visitors can walk in this
  scene" (`scene.modes` includes `explore`), and the help section.
- Locked while a job runs or in preview, as today (`disabled`, `working`).

**Acceptance.**
- Every string in README section 5 appears exactly as written in the state it
  belongs to; none of the old ones in its "Was" column remains in
  `src/collision-editor.tsx` or `src/editor.tsx`.
- In a 1600 × 960 window with four shapes and one selected, "Generate
  collision" is visible without scrolling.
- From an empty scene: "Use the whole scene", "Generate collision", "Walk
  from the walking start" lead to walking on the generated floor, with no
  visit to another tab.
- Adding a Left-out box, switching it to Area and back, duplicating, deleting
  and undoing each step leave `collisionAuthoring.volumes` as expected; the
  saved project has no new keys.
- An "entire" project opens showing one Area box and generates the same grid
  bounds as before the change (compare `gridBounds` of the two files).
- After generating, moving a shape turns the status to "The area changed
  since collision was generated" and the button to "Generate again"; undoing
  the move turns both back.
- Changing the scene's transform turns the status to "Collision is not in
  use" and it stays so until generated again or the transform is put back.
- With the walking start outside the area the warning names the view; with
  no view inside, the other line appears.
- Screen reader names: the status has `role="status"`, warnings
  `role="alert"`, groups and the switch have labels as in the wording table.
- Compared with `shots/panel-*.jpg`, the panel reads the same in each state.

**Checks.** `npm test`; `npx tsc --noEmit`; build; the scripts listed above;
`capture.mjs panel` for pictures (its selectors change with the panel; update
them in the same commit).

---

## T8 · The plan: the area from above, in the panel

After T3 and T7. Needs decision 5; can be dropped without affecting the rest.

**Objective.** The drawing at the top of step 1 and its "From above" button.

**Files in scope.** New `src/collision-plan.tsx`; `src/collision-editor.tsx`
(one slot) and its CSS; `src/runtime.ts` only for a camera pose callback if
none fits (`capture()` exists).

**Details.** An SVG 306 px wide and 124 px high, fitted to the shapes with a
margin; world X to the right, world Z downward. Footprints from
`floorOutline`; the area's fill clipped to Area shapes with Left-out
footprints drawn dark over it; outlines cased as in the scene; the selected
shape doubled with white; the walking start as a gold dot (amber outside);
the camera as a white dot with a wedge in its viewing direction, updated at
most four times a second; a scale bar of a round length (1, 2, 5, 10, 20,
50, 100 m) about a fifth of the width. Clicking a footprint selects the
smallest shape under the pointer; hovering calls `setCollisionHover`. "From
above" calls `frameCollisionArea({above:true})`.

**Acceptance.** For the three capture setups the drawing shows every shape
whole, with the right scale bar (10 m, 10 m, 50 m); clicking the small
left-out shape inside the big ball selects it; the camera marker follows the
view; the panel's height in step 1 grows by no more than 140 px.

**Checks.** `npx tsc --noEmit`; build; `capture.mjs panel`; a unit test for
the fitting and the scale-bar choice if they are written as pure functions.

---

## T9 · Help, manual tests, release notes, and one end-to-end check

After T7.

**Objective.** Everything that describes the old panel says the new, and one
check walks the whole workflow.

**Files in scope.** `src/editor-help.tsx` ("Build collision"),
`MANUAL_TESTS.md`, `RELEASE_NOTES.md`, `specs/collision/README.md` (stage 4
now points here), new `scripts/collision-panel-check.mjs`, and an "after" set
of pictures beside `current/`.

**Details.** The check, in Electron on the stand-in scene of `capture.mjs`:
empty scene → Use the whole scene → the box appears and is selected →
Generate → status "Collision is ready" → Show collision is on → Walk from the
walking start stands on the floor → Stop walking → add a Left-out box 5 m
wide through the ground → status "changed" → Generate again → that place is
solid (ray down from above it hits the top of the grid) → save, reopen →
status "Collision is ready" with the same facts.

`MANUAL_TESTS.md` gains the things a script cannot judge: the ground line and
fence on a real scan at 5 m and at about 200 m, from inside and outside; the
dimming on a bright and on a dark scene; the feel of the sliding handles; a
sloping site.

**Acceptance.** The check passes on software WebGPU in under ten minutes;
no document or help text names "Mesh", "Generate collider", "Place ball",
"Earlier" / "Later", "Coverage" or "Estimate scene bounds" for collision.

**Checks.** `xvfb-run -a node scripts/collision-panel-check.mjs`; `npm test`;
`grep -rn "Generate collider\|Estimate scene bounds\|Collision coverage" src *.md`
returns nothing outside `RELEASE_NOTES.md`'s older entries and this folder.
