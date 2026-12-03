# Collision, walking and free fly: voxel rewrite

Status: in progress, December 2026. This replaces the paged collision tiles,
the Rapier character controller and the Recast navigation mesh.

## Why

Walking does not find paths well. Collision is unpredictable and leaves many
places impossible to walk through. VR teleport is unreliable. Generation is
slow, so authors pick coarse detail (0.5 m in the aerial scene). SuperSplat's
collision works better at 5 cm voxels and its generator is fast. It has no
notion of a collision area, which a tour needs: a splat is made to be viewed
from some places and not others.

## Decisions

1. **Data.** One sparse voxel octree per scene in SuperSplat's format 1.1
   (`scene.voxel.json` and `scene.voxel.bin`). 5 cm voxels by default. The
   octree is loaded whole when the scene opens. North Graveyard's authored
   area is 686 kB. SuperSplat Viewer also loads the file whole.
2. **Generator.** PlayCanvas splat-transform's voxel pipeline (MIT): GPU
   voxelization, floor fill or exterior fill, and a capsule carve from a seed
   point. It runs in the editor's renderer process on WebGPU. The Studio feeds
   it only the Gaussians inside the authored area, already moved into the
   scene's world frame, so the grid covers the area and nothing else.
3. **Area selection.** The authored shapes stay as they are (boxes and balls,
   add and remove, in scene-local coordinates). Gaussians outside them are not
   voxelized. Floor fill then turns every column without ground into a solid
   pillar, so the edge of the area is a wall and nobody walks or flies out of
   it. Outside the grid is solid.
4. **Frame.** Voxels are stored in the scene's world frame at generation time,
   Y up. The file records the scene transform it was made with. A scene whose
   transform has changed since needs its collision generated again.
5. **Runtime collision.** A port of SuperSplat Viewer's `VoxelCollision`
   (sphere, capsule and ray queries on the octree). No physics engine.
6. **Walking.** A capsule controller modelled on SuperSplat Viewer's: fixed
   60 Hz step, gravity, a spring that holds the capsule above the floor so
   steps and slopes need no special case, jump, and a hold when the capsule
   starts inside geometry.
7. **Free fly.** Same collision, a sphere instead of a capsule.
8. **Pathfinding.** SuperSplat has none. Click to walk and VR teleport use a
   search over standable floor cells derived from the voxels: a cell is
   standable when it has floor under it and capsule clearance above it, and
   two neighbours connect when the height difference is within the step
   height. Teleport lands only on standable cells.
9. **Retired.** `shared/paged-collision*`, `shared/collision-*` generation
   code, `shared/navigation*`, `shared/paged-navigation*`, `shared/physics*`,
   `shared/walking.mjs`, `src/paged-collider.ts`, the collision worker with
   its Pyodide mesh engine, Rapier, Recast, and their checks. Tours made
   before this need their collision generated again. Until an author does
   that, a scene with old collision data has no collision.

## Measured

Spike: `repros/voxel-spike/README.md`. The Studio's own generator worker, run
through the lab page (`node scripts/build-voxel-lab.mjs`) on a desktop GPU on
December 2, 2026, with each scene's authored area and automatic detail:

| Scene | Level 0 | Selected | Voxel | Read | Voxel step | Total | File |
| --- | --- | --- | --- | --- | --- | --- | --- |
| North Graveyard, 37 m | 15.0 M | 12.5 M | 5 cm | 7.5 s | 18.8 s | 26.3 s | 688 kB |
| Hungars Aerial, 188 m | 14.0 M | 10.7 M | 20 cm | 10.5 s | 20.3 s | 30.8 s | 5.9 MB |

The aerial scene at 10 cm produced 27.6 MB in 71 s, which is why automatic
detail keeps the grid within about 1,500 voxels across. Reading only the
leaves that meet the area cut the aerial read from 28 s to 10.5 s.

The runtime core on the North Graveyard file: 23 of 23 random routes found
(median 7 ms, worst 61 ms; an unreachable target costs about 100 ms), each
walked to its end by the walker; 6,000 free-fly moves at 8 m/s never entered
geometry.

## Stages

1. Runtime core as pure modules with unit tests: octree reader and queries,
   walker, flyer, standable-cell search.
2. Generator in the editor and the saved-file plumbing.
3. Runtime integration on desktop and in VR, replacing the old system.
4. Area selection interface and removal of the retired code. The redesigned Collision panel
   (status, area, plan, generate, check) is specified and planned in
   [`panel/`](panel/README.md); its help, manual tests and end-to-end check are `scripts/collision-panel-check.mjs`.

## Speed work still open

- Voxelization is the largest step. Its cost follows the number of selected
  Gaussians.
