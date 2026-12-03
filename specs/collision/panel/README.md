# Collision panel and area visuals: redesign

Status: design, December 2026, approved by the owner with the changes listed
in "Owner review" at the end. Nothing here is implemented. Issues #12 (the
panel) and #8 (the 3D visuals of the area). The implementation plan is
`plan.md`. Two mockups sit beside this file and open offline:

- `mockup.html`: the new panel at the inspector's real width, twelve states.
- `visuals.html`: the area visuals in 3D, today's and the proposed, over a
  stand-in scene, for a 5 m, a 37 m and a 188 m area.

`current/` holds screenshots of the Studio as it is (branch `claude/voxel`,
commit 284a45b), `shots/` holds renderings of the mockups. Both sets can be
made again: `current/capture.mjs` and `src/shots.mjs`.

## Summary

The panel today asks for about thirty decisions in one scrolling column, puts
"Generate collision" at the bottom below every setting, and keeps a numbered
list whose order changes the result. The area in 3D is drawn as full wireframes
over a scene whose selected part is painted 65 % green, so from inside a large
area everything is green and the lines vanish against it.

The redesign, as the owner approved it (see "Owner review" at the end):

1. One column in three steps: **Area → Generate → Check**, with a status box
   above that says where the scene stands and warns, in one sentence each,
   when something does not fit.
2. Two groups, **Walkable area** and **Left out**, replace the ordered list. A
   place is in the area when it is inside any Walkable-area shape and inside
   no Left-out shape. Order stops mattering, so Earlier and Later go.
3. The selected shape has a **Move / Rotate** switch for the gizmo and wall
   handles that are always there. Scale as a mode goes. A box can be turned in
   any direction. The numbers stay, in a closed section.
4. "Entire scene" stops being a mode. "Use the whole scene" adds an ordinary
   box fitted to the scene.
5. The area is drawn where it meets the ground: a cased line with a waist-high
   fence, a thin frame above, no faces. What lies outside the area is dimmed;
   the inside keeps its own colours.
6. The panel sets nothing about navigation. The walking start and the modes
   visitors get stay in the Scene tab; the panel reads them and warns.

Stored data keeps its format.

## 1. How it works today

Source lines are very long; search by identifier.

### Where the panel lives

| What | Where |
| --- | --- |
| Inspector tab labelled **Mesh** (`tab==='collision'`), between Scene and View | `src/editor.tsx`, `.inspector-tabs` |
| Tools → **Generate collider** opens that tab (`openPanel('collision')`) | `src/editor.tsx`, `menus.Tools` |
| View → **Show collision** (disabled without a collider) and the same switch as a checkbox at the top of the tab | `src/editor.tsx`, `showWire`, `rt.showCollider` |
| Status-bar button while a job runs: `{scene} · {phase} · View progress` | `src/editor.tsx`, `.collision-job-status` |
| The panel | `src/collision-editor.tsx` (`CollisionEditor`), `src/collision-editor.css` |
| Edit → Duplicate selected, Delete selected; View → Frame selected; the canvas "Frame selected object" button | `src/editor.tsx`, `duplicate`, `removeSelected`, `frameSelected` |
| The job, owned by the editor so it survives a closed panel | `src/collision-job.ts` (`CollisionJob`) |
| Walk on or off for the scene, and the walking start | Scene tab → "Navigation & starts" (`scene.modes`, `scene.walkStart`) |

The inspector is 340 px wide (`--inspector-width`), its body has 19 × 17 px
padding. With a box selected the panel is about 1,430 px tall
(`current/panel-full-box-selected.png`); a 960 px window shows 852 px of it.

![The panel today, whole](current/panel-full-box-selected.png)

### What the author does today

| Job | How | Code |
| --- | --- | --- |
| Choose the scope | "Coverage" menu: Selected areas or Entire scene | `authoring.scope` |
| Entire scene | "Estimate scene bounds" runs a job that reads the scene and stores one box in `authoring.bounds`; the other shapes are kept but unused. The handle mode jumps to Scale afterwards | `job.start(id,'estimate')`, `SceneBoundsSampler`, `setGizmo('scale')` |
| Add a shape | Pick **Add** or **Remove**, then **Place ball** or **Place box** and click the scene, or **+** for a shape 3 m in front of the camera | `choose`, `runtime.pickCollisionShape`, `onCollisionPlace`, `pointInFront` |
| Its first size | Always a ball of 2 m radius or a box of 4 × 3 × 4 m, centred on the clicked point, so half of it is under the ground | `add()` |
| Select | Click a row, or click the shape in the scene: the nearest surface under the pointer wins | `click()` in `src/runtime.ts`, `intersectObjects(shapes.children)` |
| Move | **Move** mode: arrows at the shape's centre | `attachGizmo(object,'translate')` |
| Resize | Box: drag one of six cube handles to move a wall (works in any mode), or **Scale** mode about the centre. Ball: **Scale** mode only | `wallHandles`, `resizeBoxWall`, `CollisionSelectionLayer.patch` |
| Rotate | **Rotate** mode: three rings. Offered for balls too, where it does nothing | `collision-gizmos` |
| Numbers | Position X Y Z, rotation X Y Z in degrees (boxes), size X Y Z or radius | `Vector`, `patch()` |
| Add ↔ remove | "Selected shape operation" menu | `patch({operation})` |
| Reorder | **Earlier**, **Later** | swaps in `authoring.volumes` |
| Duplicate | Edit → Duplicate selected. The copy lands exactly on the original | `duplicate` in `src/editor.tsx` |
| Delete | Bin on the row, Edit → Delete selected, or **Clear selection** for all | |
| Frame | **Frame shape**, View → Frame selected | `frameCollisionSelection` |
| Options | Detail, Scene type, Opacity threshold, open by default | `InspectorSection "Collision settings"` |
| Generate | **Generate collision** at the bottom; progress and Cancel beside it | `job.start(id)` |
| Result | One line: `5 cm voxels (automatic) · 12,500,000 Gaussians · 688 kB · 26 s`, and warnings | `voxelSummary` |
| Check | "Show collision" turns itself on after a job; Walk only if it was ticked in the Scene tab | `setShowWire(true)`, `scene.modes` |

There is a limit of 128 shapes (`CollisionAuthoringSchema`).

### The "hierarchical list"

The list is flat, but it is a stack: `compileSelection` in
`shared/collision-selection.mjs` walks the shapes in order and each shape that
contains a point overwrites the answer (`selected = add`). So an Add after a
Remove fills the removed part back in, and a Remove placed before the Add it
was meant to cut does nothing. The same rule is written three more times:
`selectionStatements`, `selectionTextureStatements`, and the Radix shader in
`src/rendering/radix/sog/sh.ts` (`tinted`). Rows are named by position and
operation ("2. Remove box"), and Earlier and Later move the selected row.

### What is drawn in 3D

All of it is in `CollisionSelectionLayer` (`src/collision-selection.ts`), shown
only while the Mesh tab is open in Edit.

| Element | What it is | Values |
| --- | --- | --- |
| Surface | The shape's own mesh, see-through, both sides | opacity 0.035, `depthWrite:false`, mint `#6eedc5` for Add, coral `#f59c94` for Remove |
| Outline | Every edge of that mesh (`EdgesGeometry(geometry,1)`): 12 edges for a box, the whole 24 × 16 latitude and longitude grid for a ball | one-pixel lines, `depthTest:false`, opacity 1 selected, 0.45 otherwise |
| Wall handles | Six cubes on the selected box, one per wall | 18 px on screen at any distance (`sizeHandles`), coloured by axis: X coral `#f59c94`, Y mint `#6eedc5`, Z blue-grey `#8dbfc9`, white edges, always on top |
| Gizmo | Three's `TransformControls` at the shape's centre | world space for Move, local for Rotate and for walls |
| Tint | Every Gaussian whose centre is in the result is mixed 65 % towards `(0.20, 0.92, 0.72)` | `mesh.setSelection` → `selectionTextureData` → `tinted` in `sh.ts`; refreshed at most every 100 ms while dragging |
| Collision display | After generating: the voxel surface within 12 m of the camera (green floors, blue walls, orange undersides, a white grid) and a yellow box around the grid | `src/voxel-collision-view.ts` |

Two facts decide what can and cannot work:

- **Splats never hide these overlays.** Splats test depth but do not write it
  (`depthTest = true; depthWrite = false` in the vendored renderer). Nothing
  drawn for the area can be hidden by the ground or a wall, whatever its own
  depth settings. A depth cue has to come from the drawing itself.
- **The tint is the only element that shows the result** rather than the
  shapes. It follows the order rule exactly, per Gaussian.

How the same elements look at three sizes (real Studio, stand-in scene):

| | From outside | From inside |
| --- | --- | --- |
| 5 m | ![](current/small-outside-first-selected.jpg) | ![](current/small-inside-first-selected.jpg) |
| 37 m | ![](current/medium-outside-first-selected.jpg) | ![](current/medium-inside-first-selected.jpg) |
| 188 m | ![](current/large-outside-first-selected.jpg) | ![](current/large-inside-first-selected.jpg) |

### What the generator does with the shapes

Measured for this document on the stand-in scene at 20 cm (Open scene type):

| Case | Result |
| --- | --- |
| Edge of an area box | Open up to about 0.5 m beyond the drawn edge, solid from there: the edge is the wall |
| Remove box 5 m wide through the ground | Solid from the ground to the top of the grid, a few decimetres inside the box: visitors cannot enter |
| Remove ball 1.9 m wide where it crosses the ground | The ground is patched over (floor fill closes gaps narrower than 3.2 m) and stays walkable |
| Remove ball around a headstone, above the ground | The headstone no longer blocks; the ground under it stays |

So a Remove shape does not mean "blocked". It means "ignore the splats in
here". Wide and through the ground, that closes the place off. Small or above
the ground, it clears something that was in the way. The wording below follows
that. Room scenes were not measured.

The search for walkable space starts at the walking start if it is inside the
area, else at the entry view, else at another view inside it
(`viewpointSeed`). Only space a visitor can reach from there stays open. The
file records what it was made from: transform, shapes, options, starting point
and walking height (`voxelStudioBlock`).

## 2. Problems

### The panel

1. **The main action is out of sight.** Generate collision sits at about
   1,410 px in a column of which 852 px are visible. Options, open by default,
   stand between the shapes and the button.
2. **Two scopes are two tools.** "Entire scene" swaps the shape list for one
   box, keeps the hidden shapes ("Your other selection shapes are kept"), and
   has its own two-step ritual (estimate, then generate).
3. **Three choices before the first shape**: Add or Remove, ball or box, click
   or "+". The Add / Remove toggle also stays set, so the next shape silently
   takes the last choice.
4. **A new shape is the wrong size.** 4 m in a 188 m scene is a dot, and it is
   centred on the click, so half is below the ground. Every shape needs
   resizing before it is useful.
5. **Order changes the result and nothing says so.** The hint says coral shapes
   "take parts away again"; it does not say that a later green shape puts them
   back. "1. Add box", "3. Add ball" name a position, not a thing. Earlier and
   Later appear below the size fields, far from the list they act on.
6. **Modes hide what can be done.** A ball can only be resized in Scale mode. A
   box's walls move in any mode, but the hint about them appears only for
   boxes. Rotate is offered for balls. After an estimate the mode changes by
   itself.
7. **Duplicate makes an invisible copy**, exactly on the original.
8. **The walking start is elsewhere.** Collision is carved from it, yet it is
   set in the Scene tab. If it is outside the area the generator quietly uses
   another view, and the author learns of it from Walk: "No valid walking
   position nearby or at the walking start."
9. **Nothing between "generated" and "I trust it".** The result is one line.
   It leads with a Gaussian count. Show collision is at the top of the tab,
   away from the result. Walk needs a visit to the Scene tab. The line is kept
   in memory only: after reopening the project the panel says nothing about
   the collision the scene has.
10. **No word when area and collision part ways.** The file records what it
    was made from, but the panel never compares. A moved scene is reported
    once, in the status bar (`setCollisionState` → `onStatus`); the comment
    there reads "The collision panel shows the state; until it does…".
11. **Names from two earlier designs**: the tab is "Mesh", the menu entry is
    "Generate collider", the headings are "SCENE COLLISION", "COLLISION
    BUILDER" and "Collision coverage", the shapes are "selections".

### The visuals

Each point was checked against the code and the captures above.

1. **A ball is a cage.** `EdgesGeometry` with a 1° threshold keeps every edge
   of the 24 × 16 sphere: 744 line segments, all drawn over everything. From
   inside the 188 m ball it is a grid across the sky.
2. **No ground reference.** A box's bottom rectangle is drawn at the box's own
   bottom, usually under the ground, and since splats hide nothing it floats
   in view. Nothing marks where the area meets the ground, which is the one
   place a visitor meets its edge.
3. **No depth cue.** All edges have the same weight, front and back, near and
   far. A rotated box reads either way round.
4. **The surface does nothing visible.** At 3.5 % it is there to be clicked.
   It makes the nearest surface win, so from outside a large shape the shapes
   inside it cannot be clicked at all (reproduced in `visuals.html`, Current,
   Aerial: every click selects the big ball).
5. **Add and Remove differ by hue only**, in two colours of nearly the same
   lightness. On pale ground the mint line has a contrast of 1.0 to 1 and the
   coral 1.4 to 1: neither can be seen.
6. **The tint erases the scene and its own outline.** At 65 % everything
   inside lands near one green. Pale paving against dark grass falls from
   6.7 to 1 to 1.7 to 1, so the author can no longer see what is being
   selected. Mint lines on tinted ground are at 1.1 to 2.3 to 1. From inside a
   large area the whole view is green and no edge is in sight. The tint shows
   through the glass panels too and washes out the panel's own text.
7. **Handles borrow the shape colours.** The X handles are coral and the Y
   handles mint: the same two colours that mean Remove and Add.
8. **Handles sit at wall centres only.** Inside a large box the wall in front
   of the author has its handle tens of metres to the side, possibly behind
   the camera. Their size is a constant 18 px, so size is not the trouble;
   position and meaning are.
9. **Handles crowd a small shape.** Six cubes and the arrows share the same
   hundred pixels when a shape is small on screen.
10. **Three layers at once after generating**: tint, voxel surface, shapes and
    gizmo (`current/small-generated-show-collision-inside.jpg`).

## 3. The new panel (#12)

`mockup.html` shows every state. The author's jobs and where each is done:

| Job | In the new panel |
| --- | --- |
| Make this scene walkable | **Use the whole scene**, **Generate collision**, **Walk from the walking start**: three clicks |
| Limit where visitors can go | Draw Walkable-area shapes; the edge is drawn as the wall it becomes |
| Cut a hole or exclude a region | Add a Left-out shape |
| Check the result | Step 3: Show collision, walk test |
| Fix one spot and regenerate | Adjust a shape; the status says the area changed and Generate again becomes the main button |

![The new panel with an area drawn](shots/panel-area.jpg)

### Layout, top to bottom

**Status.** One box that is always there. It says which of these is true: no
collision yet, generating, ready (with voxel size, file size and, in the
session that made it, time), changed since generated, not in use because the
scene moved, made by an earlier version, could not be loaded. Under it come
the warnings, each one sentence, with a link when the fix is in another tab
(see "Warnings" below).

**1 · Area.**

- Empty: "Use the whole scene", "Draw a box", "Draw a ball".
- The plan: the shapes from above, with the walking start, the camera and a
  scale bar. "From above" moves the editor camera over the whole area.
- **Walkable area** and **Left out**, each with "+ Box" and "+ Ball". Rows are
  named by what they are: "Box · 37 × 25 m" (its two longest sides, which
  holds however the box is turned), "Ball · 14 m across" (tour metres,
  rounded). Pointing at a row lights the shape up in the scene and the plan.
  The selected row shows three actions: look at this shape, duplicate, delete.
- Under the lists, for the selected shape: its name; a switch between Walkable
  area and Left out; for a box, a switch between **Move** and **Rotate**; one
  line on the handles; and "Exact numbers" (closed): position, rotation on
  three axes for a box, size or radius.

**2 · Generate.** The button, one line saying which detail will be used, and
Options closed with their values in the summary line. While a job runs, the
progress bar and Cancel take the button's place. A failure stays above the
button until the next run.

**3 · Check.** Show collision with a key to its colours; "Walk from the
walking start"; and three lines of help for the three things that go wrong.

At 960 px the Generate button is above the fold with four shapes and one
selected. The two lists share one scrolling box when they outgrow 220 px, as
the list does today (190 px).

### What the panel does not set

The walking start and the modes visitors get (Viewpoints, Walk, Free fly) are
navigation settings. They stay in Scene → Navigation & starts. The panel has
no control for either and never writes `scene.walkStart` or `scene.modes`. It
reads both, shows the walking start in the scene and the plan, and warns when
they do not fit the collision.

### Warnings

Under the status box, one sentence each, amber. Only real problems:

| When | Sentence | Link opens |
| --- | --- | --- |
| Walk is on for visitors and the scene has no collision in use (none yet, made by an earlier version, scene moved since, or could not be loaded) | Walk is on for visitors, but they cannot walk until collision is generated. Generate it below, or turn Walk off in Scene → Navigation & starts. ("generated again" when there is an unused one) | Scene tab |
| Walk is on, the area has shapes, and the walking start is outside the walkable area | The walking start “{view}” is outside the walkable area, so visitors cannot start walking there. Extend the area, or choose another walking start in Scene → Navigation & starts. | Scene tab |
| Walk is on, collision is in use, the walking start is inside the area, and there is nowhere to stand within half a metre of it | Visitors cannot stand at the walking start “{view}”: the collision has no floor there, or too little headroom. Move that view, or choose another walking start in Scene → Navigation & starts. | Scene tab |
| Walk or Free fly is on, the area has shapes, and no view is inside it | No view is inside the walkable area, so visitors have nowhere to start walking or flying. Extend the area, or add a view inside it in the View tab. | View tab |
| The last generation reported something | The generator's own sentence: the file is large; there was no room to stand at the starting point; the room is not closed | none: the fix is in this panel |

The large-file warning is worked out again from the file's size after
reopening; the other two generator warnings last for the session that made the
collision.

Not warned about, because they are choices: collision in a scene where Walk is
off (Free fly uses it too); no collision in a scene that offers only
Viewpoints and Free fly; a walking start outside the area while Walk is off
(the line under the Generate button still names the view collision is worked
out from); options that differ from the defaults. "The area changed since
collision was generated" is the status itself, not a warning.

### What the list becomes

Two groups and one rule: **inside any Walkable-area shape and inside no
Left-out shape.** Order has no meaning, so it is not shown and cannot be
changed. The stored array keeps whatever order it has.

This changes one case: a Walkable-area shape listed after a Left-out shape it
overlaps. Today it fills the overlap back in; under the new rule it does not.
The panel detects that case in a stored project (an add shape after a remove
shape whose bounds meet) and says so once, above the lists: "Left-out shapes
now always win. “Box · 6 × 4 m” used to fill part of a left-out shape back in.
Check the outline before generating." The collision already generated is
untouched until the author generates again.

### Selecting, moving, resizing, rotating

The selected shape has:

- a gizmo at its centre, switched by **Move / Rotate** in the panel: three
  arrows along the world's axes, or three rings about the box's own axes. The
  rings turn a box in any direction, as today, so a box may be tilted. A ball
  has no Rotate; the switch is not shown for it. The choice holds while the
  author selects other shapes and is not stored;
- **round wall handles**, one per wall of a box, one on a ball for its size,
  in either mode. They replace Scale: there is no Scale mode.

"Exact numbers" holds what the present panel shows open: position X Y Z,
rotation X Y Z in degrees (boxes), size X Y Z or radius.

A new box stands upright in the world whatever the scene's own rotation. A new
shape is placed on the ground at the click, reaching one metre into it, and
sized to the view: about a third of the distance from the camera to the click,
between 2 m and 120 m; a box is as tall as 40 % of its width and at least
4 m. A click that misses the scene places it in front of the camera, as the
code already does, so the separate "+" button goes.

Duplicate offsets the copy by a quarter of its width along the view's right,
on the ground plane, and selects it.

In the scene a click selects the shape whose ground outline is nearest the
pointer within 10 px; otherwise the smallest shape whose footprint is under
the pointer. A large shape no longer swallows the ones inside it.

### "Entire scene"

No longer a scope. "Use the whole scene" runs today's estimate and adds its
box to the Walkable-area group as an ordinary shape. The box follows the
scene's own axes, as the estimate does today, so in a scene that is itself
tilted it is tilted too. A project stored with `scope:'entire'` opens with its
`bounds` box shown as the only Walkable-area shape; the first edit writes
`scope:'selected'` with that box as the first shape. The result is the same,
because "entire" already meant "that box alone". The shapes such a project
kept unused are dropped at that point: they were not in effect.

### Between generated and trusted

- The status box reads the facts from the loaded file, so it is right after
  reopening too.
- "Changed since generated" compares the scene with what the file records
  (shapes under the new rule, options, walking height, starting point).
- "Walk from the walking start" works in the editor whether or not Walk is on
  for visitors. While walking it reads "Stop walking" and returns to the mode
  before.
- With Show collision on, unselected shapes drop their frame and fence and
  keep only the ground line, so the voxel surface is not buried.

### Controls, before and after

With three shapes and a box selected, today's panel shows 36 controls. The
new one shows 18, with 12 more behind two closed sections (nine numbers,
three options), and three in Check once there is collision.

| Removed | Replaced by |
| --- | --- |
| Coverage menu, Estimate / Re-estimate scene bounds | "Use the whole scene" (empty state only) |
| Add / Remove toggle | "+ Box" and "+ Ball" in each group |
| Place ball, Place box, "+" in front of camera | the same four buttons; a missed click places in front |
| Bin on every row, Clear selection | Delete on the selected row; Undo |
| Scale mode | wall handles that are always there |
| "Selected shape operation" menu | Walkable area / Left out switch |
| Frame shape button | "Look at this shape" on the row; "From above" on the plan |
| Position, rotation and size fields, always open | the same fields under "Exact numbers", closed |
| Earlier, Later | nothing: order has no meaning |
| Show collision at the top of the tab | the same checkbox in Check |
| Gaussian count in the result | nothing |

Kept: Move and Rotate, as a two-way switch. Added: the plan, the walk test,
the warnings, three lines of help.

## 4. The new visuals (#8)

`visuals.html` switches between today's look and this one.

| | Today | Proposed |
| --- | --- | --- |
| 37 m, outside | ![](shots/visuals-medium-outside-current.jpg) | ![](shots/visuals-medium-outside-proposed.jpg) |
| 37 m, inside | ![](shots/visuals-medium-inside-current.jpg) | ![](shots/visuals-medium-inside-proposed.jpg) |
| 188 m, outside | ![](shots/visuals-large-outside-current.jpg) | ![](shots/visuals-large-outside-proposed.jpg) |
| 188 m, inside | ![](shots/visuals-large-inside-current.jpg) | ![](shots/visuals-large-inside-proposed.jpg) |
| 5 m, inside | ![](shots/visuals-small-inside-current.jpg) | ![](shots/visuals-small-inside-proposed.jpg) |
| A tilted box, Rotate | ![](shots/visuals-medium-tilted-box-current.jpg) | ![](shots/visuals-medium-tilted-box-rotate.jpg) |

### Ground level

One number, worked out, never asked for: the height of the feet at the walking
start (its eye height minus the walking height), or of the first view inside
the area that the generator would use. It is the same point the generator
starts from. Without any view inside the area there is no ground level and
each shape is outlined at its own base.

### Elements

| Element | Drawn | When |
| --- | --- | --- |
| **Ground line, edge** | Where a shape crosses ground level, the parts where the area actually ends. Colour core over a dark casing | Always |
| **Ground line, inner** | The rest of that outline: parts inside another Walkable-area shape, or outside the area for a Left-out shape. Thin dashes | Always |
| **Fence** | A band rising 1.2 m from the edge line, strongest at the ground, gone at the top | Shapes that reach the ground; unselected shapes lose it while Show collision is on |
| **Frame** | The shape above ground: a box's twelve edges, wherever they point, cut off at ground level; for a ball two upright circles cut off at ground level. No latitude grid, nothing under the ground | Always; unselected shapes lose it while Show collision is on |
| **Faces** | Nothing by default. One wall fills at 16 % while its handle is under the pointer or being dragged. A shape's footprint fills at 12 % while the pointer is on its row or outline | Hover and drag only |
| **Handles** | White discs with a dark rim, beside the Move arrows or the Rotate rings | Selected shape only; hidden while the shape is under 180 px across on screen, when only the gizmo remains |
| **Walking start** | A gold ring on the ground and a post 1.7 m high. A marker only: it is set in the Scene tab | Always while the panel is open; amber when outside the walkable area |
| **Outside the area** | Splats outside the result are dimmed and greyed. Inside keeps its colours | While the panel is open and there is at least one shape |

The edge and inner parts come from sampling each outline (at most 128 samples
a shape) and testing the area just inside and just outside each sample. So the
thick line is the result: the union's outer edge in mint, the rim of each hole
in coral. Overlap needs no colour of its own. A shape that changes nothing
shows as dashes only.

Shapes that do not reach ground level (a ball hung in a tree, a box in the
air) are outlined at their own base, or a ball at its widest circle, without a
fence.

### Tilted boxes

Rotate turns a box about any axis, so every element is worked out from the box
as it stands, not from an upright one.

- **Ground line.** The polygon where the box crosses ground level. It has four
  sides while only the box's side walls cross the ground, and three to six
  once the tilt brings its top or bottom face through the ground as well
  (`shots/visuals-medium-tilted-box-rotate.jpg` shows five). Edge and inner
  parts are found on that polygon as on any other.
- **Fence.** Rises straight up from the ground line, also for a leaning wall.
  It marks the line on the ground; the frame shows the lean.
- **Frame.** All twelve edges, cut off where they pass under the ground.
- **Base, when the box does not reach the ground.** The face whose outward
  direction points most nearly down.
- **Wall handles.** A wall that crosses the ground has its handle on its own
  ground segment; this can be any of the six. A wall that does not has its
  handle on the wall, near the point the camera looks at. A handle moves its
  wall along that wall's own direction, leaning with it.
- **Name.** The two longest sides, so "Box · 37 × 25 m" stays true at any
  angle.
- **Plan.** The same polygon.

### Colours, widths, opacities

| Use | Colour | Notes |
| --- | --- | --- |
| Area | mint `#6eedc5` | unchanged |
| Left out | coral `#f59c94` | unchanged |
| Casing | `#06140f` at 72 % | under every ground line |
| Selected | white `#ffffff` between casing and core | |
| Handles | white disc, rim `#0b1614` | no axis colours |
| Walking start | gold `#d9b67a`, as viewpoints are | amber `#ffd08a` when outside the area |

| Line | Unselected | Pointed at | Selected |
| --- | --- | --- | --- |
| Edge: casing / white / core, px | 5.5 / none / 2.5 | 6.5 / none / 3.25 | 8 / 5 / 2.25 |
| Inner dashes: casing / core, px; opacity | 3 / 1.25; 0.55 | 3 / 1.25; 0.8 | 3 / 1.75; 0.95 |
| Frame: core px; opacity at the nearest point | 1; 0.55 | 1.5; 0.85 | 2 over a 4.5 casing; 1 |
| Fence opacity at the ground | 0.20 | 0.28 | 0.32 |

Dash length is one seventieth of the shape's size, so a shape has about the
same number of dashes at any scale.

**Depth cue.** A frame's opacity falls evenly from its value at the shape's
nearest point to 30 % of it at its farthest point as seen from the camera. It
needs the shape's centre and radius, nothing per frame on the processor.
From inside a shape the nearest point is the camera itself.

**Contrast.** Lightness contrast (WCAG ratio) of line against background:

| Background | Mint alone | Coral alone | Casing against it | Mint on casing | Coral on casing |
| --- | --- | --- | --- | --- | --- |
| Pale paving `(0.86, 0.84, 0.78)` | 1.0 | 1.4 | 6.3 | 6.3 | 4.4 |
| Grey stone `(0.62, 0.62, 0.60)` | 1.9 | 1.3 | 4.3 | 8.1 | 5.6 |
| Dark grass `(0.16, 0.30, 0.13)` | 6.7 | 4.7 | 1.7 | 11.4 | 7.9 |
| Night sky `#0b151d` | 12.8 | 8.8 | 1.0 | 13.0 | 9.0 |

On a pale ground the casing carries the line, on a dark one the core does; the
core against its own casing is never under 4.4 to 1.

### Handles

- 18 px for the nearest, smaller with distance, never under 12 px or over
  22 px; 1.3 times larger under the pointer. The area that takes a click is at
  least 28 px across.
- A wall's handle lies on that wall's ground line and **slides along it to
  the point nearest to what the camera is looking at**, staying a tenth of the
  line's length from each end. Inside a 188 m box the handle of the wall ahead
  is ahead. The handle holds still during a drag.
- Walls that do not cross the ground (top and bottom of an upright box) carry
  their handle above and below that same point.
- A ball's one handle sits on its ground line towards the same point.
- The gizmo at the centre is the Move arrows or, for a box, the Rotate rings,
  as chosen in the panel. Wall handles work in both.

### Camera inside a shape

Nothing special is needed, because nothing depends on faces. The ground line
and fence surround the camera, the frame's posts and top edges are overhead
and fade with distance, and what is outside the area is dim beyond the fence.
Looking at a shape from the row button frames it from outside, as today.

### The view from above

The plan in the panel is that view, as a drawing: 306 × 124 px, the same
outlines, the footprint filled, the walking start, the camera with its
direction, a scale bar. A click selects, as in the list. "From above" puts the
editor camera straight over the area so the scene itself can be read as a plan
(`shots/visuals-medium-above-proposed.jpg`).

### The splat tint

It stays, turned inside out. Today a Gaussian in the area is mixed 65 %
towards green. Proposed: a Gaussian **outside** the area keeps a fifth of its
colour, is halved in brightness and gains a little blue
(`mix(grey, rgb, 0.2) × 0.5 + (0.015, 0.03, 0.05)`); inside is untouched.

- The author sees the real scene in the place they are working on.
- Left-out shapes read as holes of the same dimness. It is still the one
  element that shows the result per Gaussian, and it now matches the lines.
- Inside against outside: 3.3 to 1 on pale paving, 2.7 on grey stone, 1.5 on
  dark grass, where the loss of colour does the rest. Paving against grass
  stays 3.1 to 1 outside the area, so the outside is still readable when the
  author wants to extend into it.
- The same texture and loop, one changed line in the shader, no extra cost.
- With no shapes nothing is dimmed.

`visuals.html` also offers the alternative (green inside at 25 %) and none.

### Cost

All shapes share a handful of draw calls: edge casing, edge core, inner
dashes, frames, fences, plus the selected shape's own set and its handles.
Geometry is rebuilt when a shape changes, at most every 100 ms during a drag
(the tint's existing limit). Classifying outlines costs samples × shapes ×
2 point tests: about 0.2 million tests for 30 shapes, a millisecond or two.
At the limit of 128 shapes it is about 4 million, a few tens of milliseconds,
inside the 100 ms limit. Per frame there is only the handle placement for the
selected shape. Nothing is depth-tested, as today.

## 5. Wording

Every label, hint, warning and status. "Was" is the current text where one
exists. The Studio writes "meters" in its labels; that is kept. The step is
called Area; the group of shapes that add space is called Walkable area.

### Around the panel

| Where | Text | Was |
| --- | --- | --- |
| Inspector tab | Collision | Mesh |
| Tools menu | Set up collision | Generate collider |
| View menu | Show collision | same |
| Status bar, job running | {scene} · {phase} · View progress | same |
| Status bar, job done | Collision ready · {summary} | same |
| No scene | Select a scene to set up collision. | Select a scene to generate collision. |
| Visitor preview | Return to Edit to change the collision area. | Return to Edit to adjust collision selections. |
| Help → Build collision | Open Tools → Set up collision. Use the whole scene, or draw boxes and balls around the space visitors may enter; add left-out shapes for what should be ignored. Generate, then check with Show collision and a walk. | Open Tools → Generate collider. Add green balls or boxes… |

### Status box

| State | Title | Text |
| --- | --- | --- |
| None | No collision yet | Mark where visitors may go, then generate. |
| Loading | Loading collision… | |
| Job running, this scene | Generating collision… | You can keep working in other scenes. |
| Job running, other scene | Generating collision for {scene name} | |
| Ready | Collision is ready | {size} voxels[ (automatic)] · {file size}[ · {seconds} s] |
| Changed | The area changed since collision was generated | Visitors get the earlier collision ({size} voxels · {file size}) until you generate again. |
| Changed, options or walking height only | The settings changed since collision was generated | same |
| Scene moved | Collision is not in use | This scene has been moved, turned or scaled since its collision was generated. Generate collision again. |
| Earlier version | Collision is not in use | This scene's collision was made by an earlier version and is not used. Generate collision again. |
| Load failed | Collision could not be loaded | {message} |

### Warnings under the status box

Conditions are in section 3, "Warnings". "Scene → Navigation & starts" and
"the View tab" are links.

| Warning | Text |
| --- | --- |
| Walk on, no collision | Walk is on for visitors, but they cannot walk until collision is generated. Generate it below, or turn Walk off in Scene → Navigation & starts. |
| Walk on, collision not in use | Walk is on for visitors, but they cannot walk until collision is generated again. Generate it below, or turn Walk off in Scene → Navigation & starts. |
| Walking start outside | The walking start “{view}” is outside the walkable area, so visitors cannot start walking there. Extend the area, or choose another walking start in Scene → Navigation & starts. |
| Nowhere to stand at the walking start | Visitors cannot stand at the walking start “{view}”: the collision has no floor there, or too little headroom. Move that view, or choose another walking start in Scene → Navigation & starts. |
| No view inside | No view is inside the walkable area, so visitors have nowhere to start walking or flying. Extend the area, or add a view inside it in the View tab. |
| Large file | The collision file is {size}, which visitors download whole. Choose a coarser detail or a smaller area. (unchanged, `voxelSummary`) |
| No room at the starting point | There is no room to stand at the starting point, so walkable space was not separated from everything else. Check that the walking start is inside the collision area with standing height above it. (unchanged, `NOTICES`) |
| Room not closed | The room is not closed: open space inside it reaches the outside of the area. Use Open (outdoor), or enlarge the area to include the walls, floor and ceiling. (unchanged, `NOTICES`) |
| Order notice (once a session) | Left-out shapes now always win. “{name}” used to fill part of a left-out shape back in. Check the outline before generating. |

### Step 1 · Area

| Element | Text | Was |
| --- | --- | --- |
| Heading | Area | Collision coverage |
| Heading, right | {n} m across | |
| Empty, text | Visitors can walk and fly only inside the walkable area. Its edge becomes a wall. | Green shapes select the part of the scene visitors may enter; coral shapes take parts away again. Everything outside the selection is blocked. |
| Empty, buttons | Use the whole scene · Draw a box · Draw a ball | Coverage: Entire scene; Place box; Place ball |
| Empty, hint | The whole scene gets a box around all its splats, leaving out stray ones far away. You can adjust it afterwards. | The estimate excludes distant outliers. Review its size and position before generating. |
| Measuring | Measuring the scene… | Estimating scene bounds… |
| Measured | A box now surrounds the scene. Check it, then generate. | Scene bounds estimated. Review the box before generating collision. |
| Plan button | From above (tooltip: Look at the whole area from above) | |
| Plan, label for screen readers | The area seen from above | |
| Group | WALKABLE AREA (tooltip: Visitors may go where these shapes are.) | |
| Group | LEFT OUT (tooltip: Splats inside a left-out shape are ignored. A wide one closes the ground off. A small one clears something that is in the way.) | |
| Group buttons | + Box · + Ball (labels: Add a box to the walkable area, Add a ball to the walkable area, Add a box to leave out, Add a ball to leave out) | Add / Remove, Place ball, Place box, Add shape in front of camera |
| Empty group | Nothing is left out. | |
| Row | Box · {a} × {b} m · Ball · {d} m across | {n}. Add box · {n}. Remove ball |
| Row actions | Look at this shape · Duplicate · Delete | Frame shape · (Edit menu) · Delete selection {n} |
| Switch | Walkable area · Left out (label: Use this shape as) | Selected shape operation: Add area · Remove area |
| Switch, boxes only | Move · Rotate (label: Handles in the scene) | Move · Rotate · Scale (label: Selection handles) |
| Hint, box, Move | Drag the arrows to move the box, and a round handle to move one wall. | Drag a square face handle to move one wall; the opposite wall stays fixed. |
| Hint, box, Rotate | Drag a ring to turn the box in any direction. The round handles still move its walls. | |
| Hint, ball | Drag the arrows to move the ball, and the round handle to change its size. | |
| Hint, shape small on screen | Come closer to resize it, or use Look at this shape. | |
| Section | Exact numbers | |
| Fields | Position X Y Z · Rotation · degrees X Y Z · Size · meters X Y Z · Radius · meters | Selection position · Selection rotation · degrees · Box size · meters · Ball radius · meters |
| Placing | Click the ground where the box should go. · Click the ground where the ball should go. | Click the scene to place a green box. |
| Placing, buttons | Cancel · Esc also cancels | Cancel placement |
| Placing, over the scene | Click the ground where the box should go · Esc cancels | |
| Limit | The area can have 128 shapes. Delete one before adding another. | Selection has 128 shapes. Adjust or remove a shape before adding another. |

### Step 2 · Generate

| Element | Text | Was |
| --- | --- | --- |
| Heading | Generate | |
| Button | Generate collision · Generate again | Generate collision |
| Under the button | Automatic detail: {size} voxels for an area {n} m across. · Detail: {size} voxels. | (in the Detail menu) Automatic · 5 cm |
| Start elsewhere | Collision will be worked out from “{view}”, the first view inside the walkable area. | |
| No view inside | Collision will be worked out from the middle of the first walkable-area shape. | |
| Nothing to do | Nothing has changed since this collision was generated. | |
| Cannot yet | Add a walkable area first. · Open or create a project first. · Wait for the imports to finish. | (button disabled, no reason) |
| Running | {phase} · {done} / {total} · Cancel · Cancelling… | same |
| Failed or cancelled | {message}[ Diagnostic log: {path}] | same, as the result line |
| Section | Options, with a summary: Automatic detail · Open scene, or 10 cm detail · Room scene; the opacity threshold is named only when it is not 10 % | Collision settings |
| Options | Detail, Scene type, Opacity threshold and their three hints | unchanged |

### Step 3 · Check

| Element | Text | Was |
| --- | --- | --- |
| Heading | Check | |
| Before there is collision | After generating, look at the collision here and try walking. | |
| Collision not in use | Nothing to check until collision is generated again. | |
| Area changed | These show the earlier collision. | |
| Checkbox | Show collision | same, at the top |
| Key | floor · walls · undersides · near the camera | |
| Button | Walk from the walking start · Stop walking | |
| Walk refused | No valid walking position nearby or at the walking start. | same (runtime) |
| Section | If something is wrong | |
| Help 1 | You walk through something solid: Lower the opacity threshold in Options and generate again. | |
| Help 2 | Something that is not there blocks the way: Put a small left-out shape around it and generate again. | |
| Help 3 | Part of the area cannot be reached: It is not connected to the walking start, or the way in is narrower than a visitor. | |

The summary line becomes `{size} voxels[ (automatic)] · {file size} · {n} s`.

## 6. Stored data

No field is added, removed or changed in shape.

- `collisionAuthoring.volumes`: same array of the same shapes, `operation`
  still `add` or `remove` ("Walkable area" and "Left out" are their names in
  the panel only), `rotation` still three angles. Its order stops having
  meaning. The panel never reorders it.
- `collisionAuthoring.scope` and `.bounds`: still read. The new panel writes
  `scope:'selected'` on the first edit of an "entire" project and no longer
  writes `bounds`. The schema keeps both so older files and older Studios
  agree.
- `collisionAuthoring.options`: unchanged.
- `scene.walkStart`, `scene.modes`: read, never written by the panel. They
  are set in the Scene tab as before.
- `scene.voxel.json`: unchanged. `studio.volumes` and `studio.scope` keep
  being written; a file made before the rule change is compared under the new
  rule and shows "changed" if the two rules disagree for its shapes.
- Shape names are worked out from type and size; none is stored.

## 7. Risks

- **The order rule changes results for some stored areas.** Only where a
  Walkable-area shape follows a Left-out shape it overlaps. The panel says so
  and nothing changes until the author generates again. The owner's own
  projects should be looked at before this ships.
- **Ground level is one flat height.** On a slope the ground line floats
  above the ground on the low side and cuts under it on the high side, by the
  height difference. The fence and frame still show the wall's place. A later
  step can drape the line over generated collision where it exists; it is not
  in the plan.
- **A tilted box and its ground line.** The line is truthful but less
  familiar than a rectangle: it gains and loses corners as the box tilts, and
  the fence stands upright on it while the real wall leans, so at head height
  the wall is beside the line by the height times the tangent of the lean
  (30 cm at 10° and 1.7 m). The frame shows the lean; the collision display
  shows the result.
- **Rings and handles together.** In Rotate the three rings and up to six
  wall handles share the shape. Handles are hidden under 180 px; above that it
  needs trying by hand.
- **Rotation numbers are the scene's own.** The three angles are in the
  scene's axes, in the order the Studio stores them, as today. In a scene that
  is itself rotated they do not read as "about the vertical".
- **Sliding handles move as the camera turns.** Meant to keep them in reach;
  may feel loose. They hold still during a drag. The fallback is fixed
  mid-wall handles, a two-line change.
- **Dimming hides the outside.** An author extending the area into the dim
  part sees less there. The numbers above keep structure readable, and it was
  judged on a stand-in scene only.
- **Wide lines on WebGPU.** The Studio renders with Three's `WebGPURenderer`,
  so wide lines mean `Line2NodeMaterial` (in three 0.186), not the WebGL
  `LineMaterial` the mockup uses. It has to work inside `withOverlay` and its
  transparent ordering, and must not appear in a headset. Not tried.
- **"Walkable area" in a scene meant for flying.** The group's name says
  walkable; Free fly is limited by the same shapes. The empty-state sentence
  says "walk and fly".
- **Warnings depend on two tabs.** A warning about Walk or the walking start
  is fixed in the Scene tab. The link takes the author there; coming back is
  one click on the Collision tab.

## 8. What was verified and what was not

Verified here: every statement about today's behaviour against the code named;
today's look in the real Studio (Electron under `xvfb-run`, software WebGPU)
at 5 m, 37 m and 188 m; what Left-out shapes of different sizes do to
generated collision (Open scenes, 20 cm); both mockups render without errors
in headless Chrome, and in `visuals.html` dragging a wall handle (of an
upright and of a tilted box), dragging a Rotate ring, clicking to select and
adding shapes change the shapes as intended.

Not verified:

- Anything on a real scan. The stand-in is flat ground with blocks, written as
  about 54,000 coarse Gaussians. Floaters, sky and sloping ground are absent.
- Anything on Windows or a hardware GPU. In the captures the pressed state of
  Move / Rotate / Scale shows one click late although `aria-pressed` is right;
  this looks like CSS transitions not advancing in that environment and is not
  listed as a problem.
- Room scenes with Left-out shapes.
- The cost figures for 128 shapes: estimated, not measured.
- Whether any project of the owner's has an add shape after an overlapping
  remove shape.
- The proposed visuals inside the Studio: they exist only in the WebGL mockup.

## 9. Decisions put to the owner, and their outcome

| # | Decision | Options | Recommended | Decided |
| --- | --- | --- | --- | --- |
| 1 | What order means | (a) Left-out always wins, no order. (b) Keep "later overrides earlier" and show it | (a) | (a) |
| 2 | The splat tint | (a) Dim outside. (b) Green inside at 25 %. (c) None, lines only | (a) | (a) |
| 3 | Names | (a) Area / Left out. (b) Keep Add / Remove | (a) | "Walkable area" and "Left out" |
| 4 | Tab and menu names | (a) "Collision" and "Set up collision". (b) Keep "Mesh" and "Generate collider" | (a) | (a) |
| 5 | The plan in the panel | (a) Include. (b) Leave out; keep only "From above" | (a) | (a) |
| 6 | Walk for visitors | (a) A checkbox in Check. (b) Switch Walk on automatically after the first generation | (a) | Neither: no control in the panel; it warns instead |
| 7 | Rotation | (a) One Turn field and a turn handle; old tilted boxes offer "Stand upright". (b) Keep three rotation fields | (a) | A Move / Rotate switch for the gizmo, rotation in any direction, no Turn field, the numbers in a closed section |
| 8 | Walking start | A menu in the panel (first draft) | | Not set in the panel |

## Owner review

Decisions made by the owner after seeing the mockups, all on December 2, 2026.
The text above, both mockups and `plan.md` have been revised to match; this
section records what was decided and what each decision replaced.

- **The walking start is not set in the Collision panel.**
  It is a navigation setting and stays where it is, in Scene → Navigation &
  starts. The panel has no walking-start menu and does not write
  `scene.walkStart`. What remains: the generator keeps using the walking
  start as the place to search from when it is inside the area (and falls
  back as it does today when it is not); the 3D view keeps the walking-start
  marker while the panel is open, because it shows where that search begins;
  and when the walking start lies outside the area the panel says so in one
  line with a link that opens Scene → Navigation & starts. "Walk from the
  walking start" in Check stays: it is a test, not a setting.
- **Order: approved.** Left-out always wins; shapes have no order.
- **Splat tint: approved.** Outside the area is dimmed; inside keeps its
  colours.
- **Names: "Walkable area" and "Left out".** ("Good enough. Could call it
  'walkable area'.") The step stays "Area"; the group of shapes that add
  space, and the switch on a shape, say "Walkable area".
- **Rotation and the gizmo.** ("No turn fields, only a rotate / translate
  toggle that changes the 3D gizmo. The 3D gizmo allows rotation in any
  direction. Actually the hidden fields are fine in the dropdown.") The
  selected box has a two-way Move / Rotate switch for the gizmo. Rotate turns
  it about any axis, so boxes may be tilted, and nothing migrates or
  straightens existing boxes. Resizing stays on the wall handles; there is no
  Scale mode. There is no Turn field and no turn handle. Position, rotation on
  three axes and size remain as numbers in a closed section on the selected
  shape. This replaced the first draft's single Turn field, turn handle and
  "Stand upright". The visuals no longer assume upright boxes: see "Tilted
  boxes" in section 4.
- **The plan from above: included.**
- **Tab and menu names: "Collision" and "Set up collision".**
- **No Walk switch in the panel; warnings instead.** ("A warning isn't worth
  a toggle option: warnings when something doesn't look right are good.")
  Which modes visitors get stays with the mode checkboxes in the Scene tab.
  The panel reads `scene.modes` and never writes it. Under its status box it
  warns, in one plain sentence with a link to the place that fixes it, when
  something does not fit: the list is in section 3, "Warnings". It does not
  warn about choices, such as collision in a scene where Walk is off. Check
  keeps "Show collision" and "Walk from the walking start", which works in
  the editor whether or not Walk is on for visitors.

One reading to confirm: the walking-start warning is shown only while Walk is
on for visitors. With Walk off the walking start does not matter to visitors,
so an outside walking start is then treated as a choice, and the line under
the Generate button still names the view collision is worked out from. The
marker in the scene and the plan turns amber in both cases.
