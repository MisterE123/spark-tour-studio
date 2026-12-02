# Generator (stage 2)

What the editor-side generator does and writes. Decisions are in `README.md`.

## Files

- `src/voxel-collision-worker.ts`: the module worker. Reads level 0 with
  splat-transform, selects, converts to the world frame, runs `writeVoxel` on
  a PlayCanvas WebGPU device created on an `OffscreenCanvas`.
- `src/voxel-collision-builder.ts`: starts the worker for one job; cancelling
  terminates it.
- `shared/voxel-generation.mjs`: everything pure (automatic detail, world
  frame, starting point, leaf selection, progress wording, bounds estimate,
  result summary). Unit tested in `tests/voxel-generation.test.mjs`.
- `shared/voxel-collision-files.mjs`: names and checks of the file pair.
- `desktop/voxel-collision.cjs`: saving, local and hosted validation.
- `scripts/build-voxel-lab.mjs`: the same worker as a static page.

## Worker messages

In: `{type:'generate', request:{url, transform, authoring, seed?, capsule}}`
or `{type:'estimate', request:{url, transform, authoring}}`. `url` is the
scene's `lod-meta.json`, `meta.json` or `.sog`. `seed` is a world position.

Out: `{type:'progress', phase, completed?, total?}` any number of times, then
one of `{type:'complete', stats, files:{json, bin}}` (both `Uint8Array`,
transferred), `{type:'bounds', bounds}` or `{type:'error', message}`.

`stats`: `total`, `read`, `selected` (Gaussians at level 0, read, kept),
`voxelSize`, `automatic`, `sceneType`, `grid` (voxels X Y Z), `seed`,
`seedProvided`, `jsonBytes`, `binBytes`, `seconds:{read, voxel, total}`,
`warnings`.

## Saved files

`colliders/<uuid>/scene.voxel.json` and `colliders/<uuid>/scene.voxel.bin`.
The scene's `collider` is the JSON's reference; the binary is the same
reference with `.voxel.json` replaced by `.voxel.bin`
(`voxelBinReference`). The JSON is splat-transform's metadata plus

```
"studio": {
  "version": 1,
  "sourceTransform": {position, rotation, scale},   // the scene transform used
  "volumes": [...],        // the shapes used, scene-local; the box alone for "entire"
  "scope": "selected" | "entire",
  "options": {detail, sceneType, opacityCutoff},     // as authored; detail may be "auto"
  "seed": [x, y, z],       // world position the walkable-space search started from
  "capsule": {height, radius}
}
```

`voxelResolution` in the upstream fields is the voxel size actually used.

## Behaviour worth knowing

- **Frame.** Gaussian positions as stored in the SOG files are the scene's
  local coordinates: authored shapes and viewpoint positions are in the same
  space. World is `sceneMatrix(scene.transform)` applied to them. The lod-meta
  tree's `bound` boxes are in that local space too.
- **Automatic detail.** The finest of 5, 10, 20, 50 cm and 1 m that keeps the
  widest horizontal side of the area's world box within 1,500 voxels. The box
  is that of the "add" shapes, known before reading, so the panel can show the
  result beside the choice.
- **Starting point.** The walking start if it lies inside the area, else the
  entry view, else another view inside it; a quarter of the capsule height
  below that eye position. Without one, three quarters of the capsule above
  the ground at the centre of the first "add" shape.
- **Headroom.** For open scenes one invisible Gaussian is added at the top of
  the area's world box. splat-transform sizes the grid from the Gaussians, so
  flat ground with nothing tall on it would otherwise give a grid a few
  centimetres high.
- **Reading.** Only the `position` and `geometric` layers of level 0. For a
  streamed scene, leaves whose bounds do not meet the area are not read. A few
  rows of each leaf are checked against its bound; on a mismatch the scene is
  read whole.
- **Fills.** Open: `floorFill` with a 1.6 m dilation. Room: exterior fill with
  a 1.6 m radius. Both are splat-transform's defaults.
- **Failures surfaced.** A skipped carve (no standing room at the starting
  point), a skipped exterior fill (the room is not closed), WebGPU errors and
  device loss, and a file over about 8 MB.

## Checks

- `node scripts/voxel-collision-check.mjs`: the worker in headless Chrome on a
  software WebGPU adapter, open scene and room, octree read back.
- `xvfb-run -a node scripts/voxel-collision-editor-check.mjs`: the same
  through the Studio's panel in Electron, from a project with the retired
  options.
