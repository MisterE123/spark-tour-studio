# Collision panel and area visuals: implementation plan

The design is `README.md` in this folder, as the owner approved it on
December 2, 2026 (its last section, "Owner review", lists his decisions; the
text, the mockups and this plan already follow them). Read it first.

- Every string: README section 5.
- Every colour, width and opacity: the tables in README section 4.
- The intended result: `mockup.html` (twelve states of the panel) and
  `visuals.html` (the area in 3D, Current and Proposed, with Move / Rotate).
- A working reference for the geometry (ground outline of upright and tilted
  boxes, edge and inner parts, fence, frame, handle placement):
  `src/visuals.js`. It is written for WebGL and for a mockup; port the maths,
  not the code.

## Base

Branch `main` of `MisterE123/spark-tour-studio` at commit 284a45b, version
1.25.0. Each task is a branch from `main`, or from the branch of the task it
depends on while that has not merged. This folder
(`specs/collision/panel/`) is on branch `claude/design-mesher`; merge or copy
it first so the mockups and `current/capture.mjs` are at hand.

## Tasks and who does them

Two engineers:

- **A** has a Windows PC with a real GPU and can run the packaged Studio.
- **B** works with software rendering only (Linux, `xvfb-run`, SwiftShader).

| Task | What | Who | Needs | Why this engineer |
| --- | --- | --- | --- | --- |
| T1 | One rule for the area | A | | Small, testable anywhere; A takes it so T2 can follow at once |
| T2 | Dim outside the area | A | T1 | The look has to be judged on real scans and a real GPU |
| T3 | Outline geometry, pure | B | | Pure functions and unit tests |
| T4 | Draw the area | A | T3 | Wide lines on WebGPU, judged by eye on real scenes; must stay out of the headset |
| T5 | Handles, gizmo switch, picking | A | T4 | Pointer feel; drags on a real machine |
| T6 | Collision facts, status and warnings, walk test | B | T3 | Pure logic plus runtime methods that the software checks cover |
| T7 | The panel | B | T1, T3, T6; merges after T5 | DOM work; the Electron checks run in software |
| T8 | The plan from above | B | T3, T7 | An SVG drawing |
| T9 | Help, manual tests, notes, end-to-end check | B | T7 | Text and one scripted check |
| T10 | Windows and real-scan verification; stable checks | A | T5, T7 | Needs the packaged Studio, a real GPU and Windows |

```
A:  T1 ─► T2 ───────────► T4 ─► T5 ────────────────► T10
B:  T3 ─► T6 ─► T7 (developed alongside T4/T5, merged after T5) ─► T8 ─► T9
          T3 ─────────────► T4
```

### What can run in parallel without touching the same files

| At the same time | Why it is safe |
| --- | --- |
| T1 (A) and T3 (B) | T1: `shared/collision-selection.mjs`, `sh.ts`, its test. T3: two new files |
| T2 (A) and T3 / T6 (B) | T2 stays in the files of T1 |
| T4, T5 (A) and T6, T7 (B) | See the ownership table below: they share `src/runtime.ts` but not its lines |
| T8, T9 (B) and T10 (A) | T10 changes checks and, if needed, the autosave lines; T8 and T9 add files and edit documents |

Not in parallel: T1 then T2 (same shader lines); T4 then T5 (same class);
T7 then T8 (same component).

`src/runtime.ts` holds whole functions on single lines, so two people can
edit it as long as they keep to different identifiers:

| Engineer | Owns in `src/runtime.ts` |
| --- | --- |
| A (T4, T5) | the `collisionSelection` field and where it is mounted; `startWall`; `click`; `attachGizmo`; the gizmo's `mouseUp` and `objectChange` listeners; `setCollisionSelection`; `refreshCollisionSelection`; `clearCollisionSelection`; `pickCollisionShape`; the `onCollisionPlace` call; the frame-loop line that calls `sizeHandles`; new `setCollisionHover` |
| B (T6, T7) | `loadCollision`, `loadedCollision`, `syncCollisionFrame`, `setCollisionState`; `setMode` (one condition); `frameCollisionSelection`; new `collisionInfo`, `canStandAtWalkingStart`, `walkTest`, `stopWalkTest`, `frameCollisionArea` |

Other files: `src/collision-selection.ts`, `shared/box-walls.mjs` and
`tests/collision-selection.test.mjs` are A's. `src/collision-editor.tsx`,
its CSS, `src/editor.tsx`, `src/collision-job.ts`,
`shared/voxel-generation.mjs`, `shared/voxel-collision-load.mjs` are B's.

## Working in this repository

- Source lines are very long (whole functions on one line). Search by
  identifier; print with `grep -o`, `cut -c` or a short script.
- Unit tests: `npm test` (`node --test tests/*.test.mjs`). Types:
  `npx tsc --noEmit`. Bundle: `npx vite build`.
- Electron checks need the bundle first. On Linux:
  `xvfb-run -a node scripts/<name>.mjs`; they start Electron with a software
  WebGPU adapter (`--enable-unsafe-webgpu --enable-unsafe-swiftshader
  --use-webgpu-adapter=swiftshader --ignore-gpu-blocklist`). On Windows with a
  real GPU set `SPARK_VOXEL_HARDWARE=1`; for the packaged Studio set
  `SPARK_PACKAGED=1` as well.
- `scripts/voxel-collision-editor-check.mjs` is the living check of this
  panel and the pattern for new ones. It is known to be flaky on Windows in
  two places: clicking Cancel while that button is re-rendered, and a "Recover
  unsaved changes?" prompt after generating and reloading. T7 and T10 leave it
  stable.
- `scripts/collision-editor-check.mjs` and
  `scripts/paged-collision-editor-check.mjs` belonged to the old collision
  system and were deleted with it. If a checkout still has one, it is dead:
  do not update it.
- Pictures of the collision tab at 5 m, 37 m and 188 m on a stand-in scene:
  `xvfb-run -a -s "-screen 0 1700x2400x24" node specs/collision/panel/current/capture.mjs`.
  It writes into `specs/collision/panel/current/`, the "before" set. For
  "after" pictures change `out` to another folder; do not overwrite the set.
- Volumes are in scene-local coordinates. World is
  `sceneMatrix(scene.transform)` applied to them
  (`shared/collision-selection.mjs`). A scene scales by one factor, so a ball
  stays a ball. Sizes shown to the author are world metres
  (`size × transform.scale`), as the panel does today.
- A box's `rotation` is three angles in `YXZ` order and may tilt the box in
  any direction. Nothing in this work may assume a box is upright.
- Stored data does not change: no new keys, no migration.
- Owner's rules: replace rather than add; defaults over settings; plain words.

---

## T1 · One rule for the area: inside any add shape, inside no remove shape

Engineer A. Needs nothing.

**Objective.** Make the result independent of the order of shapes, everywhere
the rule is written, and provide the test that tells whether a stored area
would have come out differently under the old rule.

**Files in scope.**
- `shared/collision-selection.mjs`: `compileSelection`, `selectionStatements`,
  `selectionTextureStatements`; new export `orderMattered(volumes)`.
- `src/rendering/radix/sog/sh.ts`: the loop in `tinted`.
- `tests/collision-selection.test.mjs`; `tests/voxel-generation.test.mjs` only
  if a case there relied on order.

**Out of scope.** The colour applied to selected or unselected splats (T2).
The schema, `selectionTextureData` and the texture layout. Any wording.

**Details.**
- In each of the four places keep two flags while walking the shapes, "in an
  add shape" and "in a remove shape", and select when the first is set and the
  second is not.
- `orderMattered(volumes)` returns the ids of add shapes that come after a
  remove shape they may overlap. "May overlap" is a conservative test of each
  shape's bounding sphere (ball radius; half the box diagonal); false
  positives are acceptable, false negatives are not.

**Acceptance.**
- A point inside add A, remove R and add B (in that order, all overlapping) is
  not selected. Every permutation of a set of shapes selects the same points
  (a few hundred random points, three or four shapes, at least one tilted
  box).
- The generated GLSL and the TSL loop give the same answer as
  `compileSelection` for those cases (the test "selection texture preserves
  rotated, ordered ball and box operations" is rewritten for the new rule and
  renamed).
- `orderMattered` returns `[]` for add, add, remove; returns B's id for add,
  remove, add where B meets R; returns `[]` where B is far from R.
- `viewpointSeed`, `selectLeafRows` and the worker need no change and their
  tests pass.

**Checks.** `npm test`; `npx tsc --noEmit`; `node scripts/voxel-collision-check.mjs`;
`npx vite build`, then `node scripts/voxel-collision-editor-check.mjs`.

---

## T2 · Dim what is outside the area instead of greening what is inside

Engineer A. After T1 (same lines).

**Objective.** While the collision tab is open, splats in the area keep their
colours and splats outside are dimmed and greyed.

**Files in scope.** `shared/collision-selection.mjs` (last statement of
`selectionStatements` and `selectionTextureStatements`),
`src/rendering/radix/sog/sh.ts` (`tinted`), `tests/collision-selection.test.mjs`.

**Out of scope.** When the selection is set or released
(`CollisionSelectionLayer.tint`, `releaseTint`) and how often it refreshes.
Lines, handles, the panel.

**Details.** For a Gaussian not in the area:
`rgb = mix(vec3(luma), rgb, 0.2) * 0.5 + vec3(0.015, 0.03, 0.05)` with
`luma = dot(rgb, vec3(0.2126, 0.7152, 0.0722))`. With no shapes
(`selection.count == 0`) nothing changes: make sure an empty area does not dim
the whole scene. Apply it at the same point in the colour pipeline as the
present tint.

**Acceptance.**
- With the 37 m setup of `capture.mjs`: inside the area the scene's colours
  equal those with the tab closed (compare a pixel on the paving); outside
  they are darker and less saturated.
- Opening the tab on a scene without shapes changes no pixel.
- The dimming follows a dragged shape at least every 100 ms, as the tint does
  (`lastSelectionTint` in `src/runtime.ts`).
- Leaving the tab restores the scene.
- On two real scans, one bright and one dark, in the packaged Studio: the
  edge of the area can be told at a glance from inside and from outside, and
  the dim part still shows enough to extend the area into it. Save one
  picture of each beside the "after" set.

**Checks.** `npm test`; build; `capture.mjs medium`, compared with
`shots/visuals-medium-outside-proposed.jpg` and `…-inside-proposed.jpg`; the
packaged Studio on the two scans.

---

## T3 · Outline geometry, as a pure module with tests

Engineer B. Needs nothing.

**Objective.** Everything the drawing, the plan and the panel need to know
about the shapes, without Three's renderer, the DOM or the runtime, and right
for boxes turned in any direction.

**Files in scope.** New `shared/collision-outline.mjs`, new
`tests/collision-outline.test.mjs`. `three` maths classes may be imported, as
`shared/collision-selection.mjs` does.

**Out of scope.** Drawing, materials, pointer handling. Changing
`shared/collision-selection.mjs` or `shared/box-walls.mjs`.

**Exports.** All positions returned are world positions.

| Function | Returns |
| --- | --- |
| `walkingStart(scene, volumes)` | `{view, inside, seedView}`: the walking-start view, whether its position is in the area (`compileSelection`), and the view `viewpointSeed` would start from (or `undefined`) |
| `groundLevel(scene, volumes, capsule)` | World height of the feet at `seedView` (`eye.y − capsule.height`), or `null` when no view is inside the area |
| `floorOutline(volume, transform, level)` | `{points, centre, grounded}`: the closed polygon where the shape crosses `level`. A ball gives a circle of 48 to 192 points. A box gives the polygon cut from it by the horizontal plane: intersect its 12 edges with the plane and order the points around their centre; 4 points while only side walls cross, 3 to 6 when the box is tilted. When the shape does not reach `level`, or `level` is `null`: the box's face whose outward normal points most nearly down, or the ball's level great circle, with `grounded:false`. A box whose lowest point is exactly at `level` counts as grounded (cut it 1 cm higher) |
| `classifyOutline(outline, inArea, size)` | `{edge, inner}` as lists of segments. Each side is cut into pieces no longer than `size / 90`; a piece is `edge` when `inArea` differs `0.002 × size` either side of its middle (never less than 2 cm). `inArea` takes world coordinates |
| `frameSegments(volume, transform, level)` | A box's 12 edges, or a ball's two upright great circles, each cut off below `level` when the shape is grounded |
| `handlePlacement(volume, transform, level, focus)` | For a box, six `{axis, sign, position, normal}`. A wall that crosses `level` has its handle on its own ground segment, at the point nearest `focus`, a tenth of the segment's length from its ends. A wall that does not has it on the wall at the point nearest `focus`, kept within the middle 80 % of the wall. `normal` is the wall's outward direction in the world. For a ball one `{position}` on its outline towards `focus` |
| `shapeName(volume, scale)` | `Box · 37 × 25 m` from the box's two longest sides in world metres (rounded; one decimal under 10 m), or `Ball · 14 m across` |
| `areaAcross(volumes, transform)` | Widest horizontal side of `selectionWorldBounds`, for "39 m across" |
| `newShape(type, operation, point, distance, transform, id)` | A shape standing on `point` (scene-local), reaching 1 m (world) below it, `clamp(distance × 0.3, 2, 120)` world metres across; a box is `max(4, 0.4 × width)` high and upright in the world (`rotation` set so that its world orientation has no tilt); a ball has half that width as radius and its centre on the ground |
| `duplicateOffset(volume, transform, right)` | A copy moved a quarter of its largest side along `right` (world, levelled) |

**Acceptance.** Unit tests for:
- an upright box crossing the level: a rectangle at that height, corners right
  to 1 mm;
- a box tilted 20° about one horizontal axis: four points, all at the level,
  matching a hand-computed parallelogram;
- a box tilted enough that its top or bottom face crosses the level: five or
  six points, convex, all at the level, each on an edge of the box;
- a ball: radius `sqrt(r² − d²)`;
- shapes above the level: `grounded:false`, and for a tilted box the face
  chosen is the one facing most nearly down;
- two overlapping boxes: the parts of each outline inside the other are
  `inner`, the union's outline is `edge`;
- a remove box inside an add box: its whole outline is `edge`; outside the
  area: all `inner`;
- `frameSegments` of a tilted box: no point below the level, every segment on
  an edge of the box;
- `handlePlacement` for an upright box with `focus` inside and far outside,
  and for a tilted box (every handle on its wall, `normal` equal to the
  wall's world normal);
- names at 5 m, 37 m and 186 m, and that a box's name does not change when
  it is rotated;
- `newShape` at 3 m and 900 m distance, and in a scene with
  `transform = {rotation:[Math.PI,.6,0], scale:2}` (the box is upright in the
  world, its world size is as specified).
At least half the cases use a scene transform with rotation and scale.

**Checks.** `npm test`; `npx tsc --noEmit`.

---

## T4 · Draw the area: ground line, fence, frame, walking start

Engineer A. After T3. Uses T1's rule through `compileSelection`.

**Objective.** Replace what `CollisionSelectionLayer` draws for the shapes with
the elements of README section 4, for upright and tilted boxes and for balls.
Handles, gizmo and click picking stay as they are in this task.

**Files in scope.** `src/collision-selection.ts`; in `src/runtime.ts` only
A's identifiers (table above); `tests/collision-selection.test.mjs`; new
`scripts/collision-area-visuals-check.mjs`.

**Out of scope.** Handles, picking, hover and the gizmo (T5). The panel. The
splat shader (T2). The collision display (`src/voxel-collision-view.ts`).

**Details.**
- Draw in world space in the overlay scene (the way `mountHandles` already
  puts the handles there), from T3's functions. Ground level from
  `groundLevel`; walking start from `walkingStart`.
- Wide lines: `LineSegments2` from `three/addons/lines/webgpu/LineSegments2.js`
  with `Line2NodeMaterial` (the Studio uses `WebGPURenderer`; the WebGL
  `LineMaterial` will not work). Dashes for the inner parts. Confirm they draw
  through `withOverlay` / `drawWithTransparentList` in `src/runtime.ts`, on
  WebGPU and on that renderer's WebGL fallback.
- Batch: one object each for edge casing, edge core, inner dashes, frames and
  fences across all unselected shapes (colour per segment), and one set for
  the selected shape. Not one object per shape.
- Frame fade: opacity from full at the shape's nearest point to 30 % at its
  farthest, computed in the vertex stage from per-segment centre and radius.
- Fence: 1.2 m high, rising straight up from the edge parts of the ground
  line, two bands (ground to 30 % of the height falls from full to 30 % of
  the opacity, the rest to zero), both sides, no depth test.
- Rebuild only when shapes, selection, hover or ground level change; during a
  drag at most every 100 ms.
- Keep a mesh per shape for the present click picking, drawn with nothing
  visible. T5 removes it.
- Walking start: gold ring of 0.35 m radius at ground level and a post 1.7 m
  high; amber when it is outside the area. It is a marker; nothing here moves
  or sets the walking start.
- While "Show collision" is on (`colliderVisible`), unselected shapes show the
  ground line only.
- Nothing of this is drawn in visitor preview or in a headset.

**Acceptance.**
- Pictures from `capture.mjs` at the three sizes, outside and inside, show:
  no latitude grid on balls, nothing drawn under the ground, a cased ground
  line with a fence, dashes where a shape's outline changes nothing, coral
  rims on remove shapes inside the area, the walking start marker. Beside
  `shots/visuals-*-proposed.jpg` they read the same.
- A box rotated to `[0.42, 0.3, 0.24]` shows a ground line of five sides that
  matches `floorOutline`, a frame that follows the tilt and ends at the
  ground, and a fence standing upright on the line
  (`shots/visuals-medium-tilted-box-rotate.jpg`).
- On the pale paving of the stand-in scene the ground line is plainly visible
  (casing), and on the dark grass too (core).
- With 30 shapes the layer adds at most 14 draw calls
  (`renderer.info.render.calls` with and without the tab open).
- A rebuild for 128 shapes takes under 50 ms on the development machine.
- Opening and closing the tab twenty times leaves
  `renderer.info.memory.geometries` where it started.
- In a headset session and in visitor preview nothing of the layer is drawn.
- Existing tests about the tint target and handle placement still pass or are
  rewritten for the new structure; none is deleted without a replacement.

**Checks.** `npm test`; `npx tsc --noEmit`; build; `capture.mjs`;
`scripts/collision-area-visuals-check.mjs`, which opens the 37 m project,
asserts the draw-call, timing and disposal limits and saves two pictures;
the packaged Studio on a real scan at about 5 m and about 200 m.

---

## T5 · Handles, the Move / Rotate gizmo, picking and hover

Engineer A. After T4.

**Objective.** The selected shape shows round wall handles in either mode and
a gizmo that is the Move arrows or, for a box, the Rotate rings. Scale as a
mode is gone. Clicks pick by outline.

**Files in scope.** `src/collision-selection.ts`; in `src/runtime.ts` only
A's identifiers; `shared/box-walls.mjs` (add `resizeBall(volume, point)`);
`tests/collision-selection.test.mjs`, a test for the new `box-walls`
function; `scripts/collision-area-visuals-check.mjs`;
`scripts/authoring-movement-check.mjs` only where it relied on Scale mode or
on the cube handles.

**Out of scope.** The panel's controls (T7 adds the Move / Rotate switch; until
then the present panel's Move and Rotate buttons drive the same argument and
its Scale button does nothing new). Any "turn" handle or upright-only
behaviour: there is none.

**Details.**
- `setCollisionSelection(sceneId, volumes, selected, mode)` with `mode`
  `'translate'` or `'rotate'`. `'scale'` is accepted until T7 lands and
  treated as `'translate'`. A ball always gets `'translate'`.
- Move: `TransformControls` in translate mode, world space, as today. Rotate:
  rotate mode, local space, all three rings, as today; the result is written
  through `CollisionSelectionLayer.patch` as today, so a box can end at any
  orientation.
- Handles are camera-facing discs: white, rim `#0b1614`, a dark dot in the
  middle. 18 px for the nearest, `18 × nearest / distance` for the others,
  kept within 12 to 22 px, 1.3 times larger under the pointer. The pick
  radius is at least 14 px. No handle uses mint or coral.
- Placement from T3's `handlePlacement`, with `focus` the point where the
  view's centre ray meets ground level (the point under the camera when it
  looks above the horizon or the hit is more than 2,000 m away). Recompute
  when the camera moves; hold still during a drag.
- A wall handle drags as today (single-axis arrow of `TransformControls`
  along the wall's own axis, `resizeBoxWall`), in Move and in Rotate. The
  size handle of a ball does the same along the line from the centre and sets
  the radius (`resizeBall`). After a wall drag the gizmo returns to the mode
  chosen.
- Under 180 px across on screen the selected shape shows its gizmo only.
- While a wall handle is under the pointer or dragged, fill that wall at 16 %.
- `setCollisionHover(id)` on the runtime: the hovered shape gets the
  "pointed at" weights and a 12 % fill of its ground polygon.
- Click picking: the shape whose ground outline passes within 10 px of the
  pointer, nearest first; otherwise the smallest shape whose ground polygon is
  under the pointer's ground point. Remove the picking meshes of T4.
- `onCollisionPlace(point, type, operation, distance)`: add the distance from
  the camera to the placed point.

**Acceptance.**
- Dragging a wall handle moves that wall and leaves the opposite one where it
  was, for an upright box and for a box rotated to `[0.42, 0.3, 0.24]`;
  rotation is equal before and after to 1e-6.
- Dragging a ball's handle changes only its radius.
- In Rotate, dragging a ring changes only `rotation`; position and size are
  equal before and after to 1e-6. All three rings work. Wall handles are
  shown and work while Rotate is on.
- A ball selected while the mode is Rotate shows the Move arrows.
- Each drag is one undo step.
- From inside the 188 m ball of the capture setup, with the camera at eye
  height looking at the ground 30 m ahead, the size handle is on screen. From
  inside the 37 m box, the handle of the wall ahead is on screen.
- In the 188 m setup seen from outside, clicking the small remove ball selects
  it (today it selects the big ball).
- With the selected shape 100 px across, only the gizmo is shown.
- Escape still cancels a placement.

**Checks.** `npm test`; `npx tsc --noEmit`; build;
`node scripts/authoring-movement-check.mjs`;
`scripts/collision-area-visuals-check.mjs` extended with the drags and clicks
above, driven by real pointer events; by hand in the packaged Studio: resize,
move and rotate a box from inside and outside at 5 m and at about 200 m.

---

## T6 · Collision facts, status and warnings, walk test

Engineer B. After T3 (for `walkingStart`). Independent of T1, T2, T4, T5.

**Objective.** Give the panel what it has to say and the two actions it lacks,
with the deciding logic as pure, tested functions.

**Files in scope.** `shared/voxel-collision-load.mjs` (`loadVoxelCollision`
result), `shared/voxel-generation.mjs` (`voxelSummary`, new
`collisionChanges`), new `shared/collision-status.mjs` and
`tests/collision-status.test.mjs`, `tests/voxel-generation.test.mjs`,
`tests/voxel-collision-load.test.mjs`; in `src/runtime.ts` only B's
identifiers; `scripts/voxel-collision-runtime-check.mjs` and
`scripts/voxel-collision-editor-check.mjs` where they assert the summary.

**Out of scope.** Any control or markup (T7). Writing `scene.walkStart` or
`scene.modes`: nothing in this work writes them. The generator and its worker.

**Details.**
- `loadVoxelCollision` also returns the file's `studio` block and the byte
  sizes of both files. The runtime keeps them with `loadedCollision` and
  exposes `collisionInfo: {voxelSize, bytes, studio} | undefined`.
- `collisionChanges(studio, scene, navigation)`: `{area, settings}`. `area`
  is true when the shapes that would be used now (`selectionVolumes`) differ
  from `studio.volumes`: compare the two as sets of shapes without ids
  (type, operation, position, rotation, size, to 1e-6), ignoring order.
  `settings` is true when options, capsule height or the starting point
  (`viewpointSeed`, to 1 mm) differ. A missing `studio` block gives both
  false.
- `voxelSummary(stats)`: `5 cm voxels (automatic) · 688 kB · 26 s`, without
  the Gaussian count. `collisionFacts({voxelSize, bytes})` gives the same
  line without "(automatic)" and time, for a collision that was loaded.
- `collisionStatus(input)` in `shared/collision-status.mjs` returns
  `{state, title, text, warnings}` exactly as README section 5 ("Status box",
  "Warnings under the status box") and section 3 ("Warnings") define them.
  `input`: the scene (modes, walking start, views, authoring, transform), the
  project's navigation settings, the runtime's `collisionState` and
  `collisionMessage`, `collisionInfo`, the job's snapshot (working, scene,
  warnings, seconds), and `canStand` (true, false or unknown). Each warning
  is `{id, text, link}` with `link` `'scene'`, `'views'` or none. Rules:
  - Walk on (`modes` includes `explore`) and no collision in use → the
    "cannot walk until collision is generated" warning ("again" when the
    state is stale, old or failed).
  - Walk on, the area has shapes, `walkingStart().inside` false → walking
    start outside.
  - Walk on, collision in use, start inside, `canStand === false` → nowhere
    to stand.
  - Walk or Free fly on, the area has shapes, no view inside → no view
    inside.
  - Job warnings as they are; the large-file warning also from
    `collisionInfo.bytes` when no job ran this session
    (`LARGE_VOXEL_FILE_BYTES`).
  - Nothing else. In particular no warning for collision with Walk off, for
    no collision with Walk off, or for a walking start outside with Walk off.
- `canStandAtWalkingStart()`: with collision in use, whether `standingPlace`
  finds a place within 0.5 m of the walking start's world position; undefined
  without collision.
- `walkTest()`: in Edit, enter Walk from the walking start even when the
  scene's `modes` do not include it; `stopWalkTest()` returns to the mode
  before. Use `setMode('explore', true, true)` with the `modes` test skipped
  for this call only. A refusal reports the runtime's own message.
- `frameCollisionArea({above})`: put the camera where it sees every shape
  (`selectionWorldBounds`), from straight above when `above` is true, else
  from its present direction.
- The stale notice that `setCollisionState` sends to the status bar stays in
  this task; T7 removes it when the panel shows the state.

**Acceptance.**
- Unit tests: `collisionChanges` for an unchanged scene (both false), a moved
  shape (area), a rotated box (area), a reordered list (neither), a changed
  opacity threshold, walking height, and a walking start moved by 2 cm
  (settings each), a file without `studio` (both false).
- Unit tests for `collisionStatus`: one per row of the two README tables, and
  the three "not warned about" cases, comparing the full sentences.
- `voxelSummary` matches the new line; the large-file warning is unchanged.
- In the Electron check, after generating: `collisionInfo` gives the voxel
  size and both file sizes; after reopening the project it gives the same.
- `walkTest()` on a scene whose `modes` are `['jumps','fly']` puts the walker
  on the floor at the walking start; `stopWalkTest()` restores Free fly. A
  visitor (not editing) is still refused Walk in that scene. `scene.modes` is
  unchanged throughout.
- `frameCollisionArea({above:true})` leaves every shape's world box inside
  the view frustum, including a tilted box.

**Checks.** `npm test`; `npx tsc --noEmit`; build;
`xvfb-run -a node scripts/voxel-collision-editor-check.mjs`;
`xvfb-run -a node scripts/voxel-collision-runtime-check.mjs`.

---

## T7 · The panel

Engineer B. After T1, T3 and T6. Can be built while A works on T4 and T5
(against the present visuals); merge after T5, because without T5 a ball has
no size handle once Scale is gone.

**Objective.** Replace `CollisionEditor` with the panel of `mockup.html`:
status and warnings, Area, Generate, Check.

**Files in scope.**
- `src/collision-editor.tsx`, `src/collision-editor.css` (rewritten).
- `src/editor.tsx`: tab label "Collision"; Tools entry "Set up collision";
  the "Show collision" checkbox and the "SCENE COLLISION" heading leave the
  tab's top and `showWire` / `setShowWire` are passed to the panel; the job's
  `bounds` callback adds an add box to `volumes` (new id, selected) instead
  of writing `bounds`; `duplicate` uses T3's `duplicateOffset`; a callback
  that opens another inspector tab for the warning links; the "no scene" and
  "preview" lines.
- `src/collision-job.ts`: estimate texts ("Measuring the scene…", "A box now
  surrounds the scene. Check it, then generate.").
- In `src/runtime.ts`: remove the status-bar notice in `setCollisionState`.
- Checks that name the old controls and must pass again:
  `scripts/voxel-collision-editor-check.mjs`,
  `scripts/authoring-movement-check.mjs`, `scripts/xr-polish-check.mjs`,
  `scripts/editor-warmup-check.mjs`. And `current/capture.mjs` in this
  folder, whose selectors change with the panel.

**Out of scope.**
- Any control for the walking start or for the modes visitors get. The panel
  must not write `scene.walkStart` or `scene.modes`.
- The plan drawing (T8): leave a slot at the top of step 1.
- The 3D layer (T4, T5) and the generator.
- New stored keys, and any change to how shapes are stored.

**Details.**
- Structure, states and every string: README sections 3 and 5 and the twelve
  states of `mockup.html`. Use the Studio's own classes and components
  (`Field`, `Vector`, `Button`, `IconButton`, `.segmented`, `.muted`,
  `.eyebrow`, `details`); icons from `src/material-symbols.ts`.
- Status and warnings: render `collisionStatus(...)` of T6. Recompute when the
  scene, the job snapshot or the runtime's collision state changes
  (`onCollisionState`); ask `canStandAtWalkingStart()` when collision becomes
  ready and when the walking start or its view changes. A warning's link opens
  the Scene tab (scrolled to "Navigation & starts") or the View tab.
- Groups "WALKABLE AREA" (`operation:'add'`) and "LEFT OUT"
  (`operation:'remove'`): rows are buttons with `aria-pressed`; hovering or
  focusing a row calls `setCollisionHover`. The two lists share one scrolling
  box above 220 px. Selected-row actions: `frameCollisionSelection`,
  duplicate, delete.
- For the selected shape, under the lists: its name; the Walkable area / Left
  out switch (writes `operation`); for a box the Move / Rotate switch (panel
  state, not stored; passed to `setCollisionSelection`; default Move; kept
  when another shape is selected; not shown for a ball); the hint for the
  mode; and "Exact numbers", a closed `details` with Position, Rotation ·
  degrees (boxes, three angles as stored) and Size · meters or Radius ·
  meters, behaving as the present fields do.
- "+ Box" / "+ Ball" and the two "Draw" buttons start a placement
  (`pickCollisionShape`); `onCollisionPlace` builds the shape with `newShape`.
  The hint is shown in the panel and over the scene.
- "Use the whole scene" starts the estimate job.
- A project with `scope:'entire'`: show `bounds` as the one walkable-area
  shape; on the first edit write `scope:'selected'` and `volumes:[that box
  with a new id]`. Never write `scope:'entire'` or `bounds`.
- The order notice appears once per scene per session when
  `orderMattered(volumes)` is not empty.
- Generate: label, reason line and forecast per the wording table, including
  the line that names the view collision is worked out from when that is not
  the walking start. Progress and Cancel replace the button while this
  scene's job runs; a failure stays above the button.
- **Cancel must be one element for the whole job.** Today the button is
  rendered beside "Generate collision" and re-rendered with every progress
  message, which is one of the two reasons the editor check fails on Windows.
  Mount the progress block once when the job starts; update only the text and
  the bar inside it; never key it on progress.
- Options: the present three controls and hints inside a closed `details`
  whose summary names the values; open by default only when a value differs
  from the default.
- Check: Show collision with its key, "Walk from the walking start" / "Stop
  walking" (`walkTest`, `stopWalkTest`), and the help section. No switch for
  visitors.
- Locked while a job runs or in preview, as today (`disabled`, `working`).

**Acceptance.**
- Every string in README section 5 appears exactly as written in the state it
  belongs to; none of the old ones in its "Was" column remains in
  `src/collision-editor.tsx` or `src/editor.tsx`.
- `grep -n "walkStart\|\.modes" src/collision-editor.tsx` shows reads only;
  after every action in the panel the saved project's `walkStart` and `modes`
  are what they were.
- In a 1600 × 960 window with four shapes and one selected, "Generate
  collision" is visible without scrolling.
- From an empty scene: "Use the whole scene", "Generate collision", "Walk
  from the walking start" lead to walking on the generated floor, with no
  visit to another tab.
- Adding a Left-out box, switching it to Walkable area and back, rotating it
  with the rings, typing a rotation, duplicating, deleting and undoing each
  step leave `collisionAuthoring.volumes` as expected; the saved project has
  no new keys.
- Move / Rotate changes the gizmo in the scene; selecting a ball hides the
  switch; selecting a box again shows it in the mode it was in.
- An "entire" project opens showing one walkable-area box and generates the
  same grid bounds as before the change (`gridBounds` of the two files).
- After generating, moving a shape turns the status to "The area changed
  since collision was generated" and the button to "Generate again"; undoing
  the move turns both back.
- Changing the scene's transform turns the status to "Collision is not in
  use"; it stays until generated again or the transform is put back.
- With Walk ticked in the Scene tab and no collision, the first warning
  appears and its link opens the Scene tab; unticking Walk removes it. With
  Walk ticked and the walking start outside the area, the second appears and
  names the view.
- Screen reader names: the status has `role="status"`, warnings
  `role="alert"`, groups and switches have the labels of the wording table.
- `scripts/voxel-collision-editor-check.mjs`, updated for the new panel,
  passes ten times in a row on software rendering, and its Cancel step holds
  one element handle from the first progress message to the click.
- Compared with `shots/panel-*.jpg`, the panel reads the same in each state.

**Checks.** `npm test`; `npx tsc --noEmit`; build; the four scripts listed
above; `capture.mjs panel` for pictures.

---

## T8 · The plan: the area from above, in the panel

Engineer B. After T3 and T7.

**Objective.** The drawing at the top of step 1 and its "From above" button.

**Files in scope.** New `src/collision-plan.tsx`; `src/collision-editor.tsx`
(the slot) and its CSS; a pure helper module and its test if the fitting is
written that way.

**Out of scope.** A top-down render of the splats. Dragging shapes in the
plan. Anything in `src/runtime.ts` beyond calling `frameCollisionArea` and
reading the camera's pose.

**Details.** An SVG 306 px wide and 124 px high, fitted to the shapes with a
margin; world X to the right, world Z downward. Ground polygons from
`floorOutline` (so a tilted box shows the polygon it cuts from the ground,
and a shape that does not reach the ground shows its base); the area's fill
clipped to add shapes with remove shapes drawn dark over it; outlines cased
as in the scene; the selected shape doubled with white; the walking start as
a gold dot (amber outside the area); the camera as a white dot with a wedge
in its viewing direction, updated at most four times a second; a scale bar of
a round length (1, 2, 5, 10, 20, 50, 100 m) about a fifth of the width.
Clicking a polygon selects the smallest shape under the pointer; hovering
calls `setCollisionHover`. "From above" calls
`frameCollisionArea({above:true})`.

**Acceptance.** For the three capture setups the drawing shows every shape
whole, with the right scale bar (10 m, 10 m, 50 m); a tilted box's polygon
equals `floorOutline`'s; clicking the small remove shape inside the big ball
selects it; the camera marker follows the view; step 1 grows by no more than
140 px.

**Checks.** `npx tsc --noEmit`; build; `capture.mjs panel`; `npm test` for
the fitting and scale-bar helper.

---

## T9 · Help, manual tests, release notes, and one end-to-end check

Engineer B. After T7.

**Objective.** Everything that describes the old panel says the new, and one
check walks the whole workflow on software rendering.

**Files in scope.** `src/editor-help.tsx` ("Build collision"),
`MANUAL_TESTS.md`, `RELEASE_NOTES.md`, `specs/collision/README.md` (stage 4
points here), new `scripts/collision-panel-check.mjs`, and an "after" set of
pictures in `specs/collision/panel/after/`.

**Out of scope.** Application behaviour. The version number and release
(see `AGENTS.md`; the owner decides when).

**Details.** The check, in Electron on the stand-in scene of `capture.mjs`:
empty scene → Use the whole scene → the box appears and is selected →
Generate → status "Collision is ready" → Show collision is on → Walk from the
walking start stands on the floor → Stop walking → add a Left-out box 5 m
wide through the ground → status "changed" → Generate again → that place is
solid (a ray down from above it hits the top of the grid) → rotate that box
with the Rotation fields → status "changed" → tick Walk in the Scene tab with
the walking start moved outside the area → the warning names the view → save,
reopen → status and warnings as before. Throughout, `scene.walkStart` and
`scene.modes` change only through the Scene tab.

`MANUAL_TESTS.md` gains what a script cannot judge, to be done in T10: the
ground line and fence on a real scan at 5 m and at about 200 m, from inside
and outside; a tilted box; the dimming on a bright and on a dark scene; the
feel of the sliding handles and of Rotate with handles shown; a sloping site.

**Acceptance.** The check passes on software WebGPU in under ten minutes; no
document or help text names "Mesh", "Generate collider", "Place ball",
"Earlier" / "Later", "Coverage" or "Estimate scene bounds" for collision.

**Checks.** `xvfb-run -a node scripts/collision-panel-check.mjs`; `npm test`;
`grep -rn "Generate collider\|Estimate scene bounds\|Collision coverage" src *.md`
returns nothing outside older entries of `RELEASE_NOTES.md` and this folder.

---

## T10 · Windows and real scans: verify, and leave the checks stable

Engineer A. After T5 and T7 (and T8, T9 if they have landed).

**Objective.** Confirm the work on the machine and the scenes it is for, and
make `scripts/voxel-collision-editor-check.mjs` reliable on Windows.

**Files in scope.** `scripts/voxel-collision-editor-check.mjs`,
`scripts/collision-panel-check.mjs`; if the cause below is in the
application, the autosave lines only: the autosave effect in `src/editor.tsx`
(`window.studio.autosave`, 1.5 s after a change), `project:autosave` and the
reading of `autosave.json` in `desktop/main.cjs`, `shared/recovery.mjs`.
`TEST_RESULTS.md` for what was found.

**Out of scope.** New features. Tuning colours or widths beyond what the
README gives, unless a real scan shows a line cannot be seen; then say so and
change the README's table in the same commit.

**Details.**
- **The recovery prompt.** After generating, saving and reloading, the check
  sometimes meets "Recover unsaved changes?" on Windows. Find out why before
  changing the check. Two candidates: an autosave started before Save
  finishes and writes `autosave.json` after Save cleared it; or the job's
  `complete` callback changes the project after the save. If a real author
  could meet it (save, close, reopen, be asked to recover what was saved), fix
  the race in the application. If it is only the check's timing, make the
  check wait for the state it needs. Do not dismiss the prompt blindly.
- **Cancel.** With T7's single Cancel element the click should hold. Confirm
  on Windows.
- Run both checks on Windows, with `SPARK_VOXEL_HARDWARE=1`, from source and
  from the packaged Studio (`SPARK_PACKAGED=1`).
- Do the manual tests T9 added to `MANUAL_TESTS.md` on real scans, among them
  the owner's graveyard scene (boxes 12 to 37 m) and the aerial scene (a ball
  of 93 m radius).
- Open the owner's projects and note any in which the order notice appears
  (an add shape after an overlapping remove shape).

**Acceptance.**
- `voxel-collision-editor-check.mjs` passes 10 times in a row on Windows with
  a real GPU from source, and 5 times against the packaged Studio; the cause
  of each former failure is written in the commit message.
- `collision-panel-check.mjs` passes on Windows.
- `TEST_RESULTS.md` records, with pictures: the area visuals at about 5 m and
  about 200 m from inside and outside on real scans; a tilted box; the
  dimming on a bright and a dark scene; whether wide lines, fence and handles
  render on the hardware WebGPU path and stay out of a headset session;
  frame time with the collision tab open against closed on the aerial scene.
- Anything that does not hold on real scenes is written up as a short list
  for the owner, with a picture each.

**Checks.** The two scripts as above; `npm test`; the packaged build as
`AGENTS.md` describes for local verification.

## Open after T9

- The 'Come closer to resize it' hint (README section 3) is not implemented: it needs a screen-size signal from the runtime. Left for the next release; nothing blocks on it.
- Hovering a row in the panel's shape list should highlight that shape in the plan from above (the plan already calls `setCollisionHover` when its own polygons are hovered, but the rows do not drive the plan's highlight). Left for the next release.
- authoring-movement-check, editor-warmup-check and xr-polish-check (and the paged-GLB parts of collision-editor-check) still use retired RAD or GLB fixtures; they need a harness rewrite, not a panel change.

