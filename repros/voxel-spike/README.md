# Voxel collision spike

A test page that runs PlayCanvas splat-transform's voxel pipeline in a browser
with WebGPU on a streamed SOG scene, restricted to an authored collision area.
It settled how the Studio generates collision. See `specs/collision/README.md`.

## Build

```
npm i --no-save @playcanvas/splat-transform@3.13.1 playcanvas@2.24.3
git clone --depth 1 --branch v1.44.0 https://github.com/playcanvas/supersplat-viewer repros/voxel-spike/supersplat-viewer
npx esbuild repros/voxel-spike/entry.js --bundle --format=esm --platform=browser --external:node:* --outfile=voxlab.js
```

Serve `voxlab.js`, a page that loads it as a module, and
`node_modules/@playcanvas/splat-transform/lib/webp.wasm` beside it. Then call
`voxelize({base, matrix, volumes, voxel, seed, floorFill, carve})` from the
console. `matrix` is the scene transform as 16 column-major numbers. `volumes`
are the authored shapes as inverse matrices in scene-local coordinates.
`column(x,z)` and `heightMap(step,yTop)` read the result back through
SuperSplat Viewer's own collision reader.

## Result, December 2, 2026

North Graveyard, 14,973,026 Gaussians at level 0, authored box of 27.4 m by
25 m by 3 m, 5 cm voxels, floor fill and capsule carve, desktop GPU in the
Claude desktop browser pane:

| Step | Time |
| --- | --- |
| Read level 0 from the SOG files | 9.5 s |
| Select 12,484,546 Gaussians in the box | 0.7 s |
| Voxelize, fill, carve and write | 20.5 s |

Output: `scene.voxel.bin` 686 kB (200 kB gzipped). A top-down height map shows
the selected area as open ground with the headstones as obstacles and solid
outside the box.

The same scene with a selection of 5.3 million Gaussians took 9.6 s for the
voxel step. A software GPU (llvmpipe) needed 31 s for a 12,000-voxel grid, so
the pipeline needs a hardware GPU for real scenes.
