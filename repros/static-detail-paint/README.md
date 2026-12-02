# Progressive detail while standing still

The question is whether a visitor can stop in front of the church or a marker, see finer nearby surfaces fill in, and immediately look or move elsewhere. A fixed desktop camera and a tracked headset have different requirements. In a headset the displayed camera must follow every new eye pose throughout refinement.

## Try the experimental viewer

**Settings → Display → Visibility-guided detail** enables the live selector in a Studio export. The same switch is on the VR wrist. It starts enabled on the experimental branch. Opening an existing streamed SOGS project in the new Studio and exporting it again is sufficient. [Live selection and matched image results](LIVE_VISIBILITY.md)

Open a streamed SOGS scene in the experimental viewer and stop near a surface. **Settings → Display → Stationary detail** starts on in desktop and immersive VR. It works independently of **Automatically adjust detail**. For a comparison, toggle Stationary detail off and on from the same position. The wrist and browser controls share the preference, and an explicit opt-out survives a reload.

Stationary detail uses the camera or the direction the headset faces. It follows the center and neighboring rays through the streamed leaf bounds. It first tries to finish the nearest surface to level zero (or the finest authored level), then refines surrounding and overlapping regions. This works on WebGPU with GPU sorting. WebGL2 and asynchronous CPU sorting retain ordinary streaming.

When the GPU has room, refinement earns a bounded geometry allowance over successive intervals. Central ranges can spend up to 45% of the moving budget, capped at 196,608 extra splats on desktop or 65,536 in VR. Peripheral ranges retain the smaller 8% allowance capped at 32,768. Local source detail, available memory, and frame delivery can limit how much is recovered. A large indivisible range may need several seconds of headroom. Both eyes still draw from the current pose. Resuming travel clears the optional geometry on the first draw.

If the headset is already missing its frame budget, it can try one focused replacement while stopped. It pays for that replacement by selecting coarser, already-resident geometry outside a protected 20-degree cone. Both sides switch together once the target is ready. Up to 16,384 splats can be exchanged. If the available peripheral savings cannot pay for any focal range, the moving selection remains on screen.

To judge the image, stop facing the Rumberger marker in North Graveyard or the front door of the church in Hungars Aerial and toggle **Stationary detail**. The [matched-pose comparison](head-detail-evidence.json) compares the previous and updated desktop viewer against a level-zero reference. It preserves the moving selection outside bounds intersecting the central crop. The [replay script](head-detail-check.mjs) takes browser captures at the end of an uninterrupted stop. It uses recorded headset poses on a desktop GPU. An intersecting leaf box can contain empty space or sit behind the visible surface.

The **VR movement comfort shield** starts on. Sustained virtual movement darkens the edges over about 180 ms. After the stick settles, the shield fades away over about 300 ms. A lower release threshold keeps the shield stable near rest, and physical head turns alone keep the center and edges clear. Switch it off in **Settings → Movement** on the wrist or in the browser's VR settings. The browser remembers your choice.

The production stereo regression streams a 64-splat moving selection, an intermediate 128-splat selection and a 256-splat final selection. It holds the finest request open and verifies that the intermediate geometry stays visible. It compares both eye images after a 0.02° turn and a 0.25 mm translation, including exact returns. It also checks the first moving frame and opt-out. To run it on a WebGPU-capable GPU, set `SPARK_XR_STATIONARY_DETAIL=1` and `SPARK_XR_HARDWARE=1`, then run `node scripts/radix-xr-layers-check.mjs`. The software WebGPU CI run exercises a missed frame budget, where both eyes continue updating with the moving selection. Both use synthetic tracking and actual eye textures. Perceived comfort still needs a wearer test.

## What changes in the two scenes

These matched replays use streamed SOGS from a private tour, the same camera and eye resolution for each pair, and a deliberately generous research allowance of 1.2 million extra visible-nearby splats. This allowance exposes the available source detail. It is independent of the desktop viewer's runtime budget.

| View | Moving selection | Stationary reference | Visible difference |
| --- | ---: | ---: | --- |
| Hungars Aerial, looking at the church front | 173,120 | 1,373,115 | Brickwork and roof edges become clearer. |
| North Graveyard, starting viewpoint | 419,257 | 1,619,257 | Individual leaves and grass emerge in the foreground. |
| North Graveyard, close to the Rumberger marker | 424,893 | 1,624,873 | The inscription was already readable. Most of the gain is around the stone and in the grass. |

The baseline uses both views for selection. The image comparisons use the left eye at 1680 × 1760. In each view the finished 16-rectangle image matched a direct fine render byte for byte. Scissoring the existing full-scene draw cost roughly 7 ms per rectangle on this desktop and 114–119 ms to complete all rectangles. It repeated the work of submitting the geometry for every rectangle. Finer work distribution requires culling before submission.

## Keeping the camera live

In one earlier Quest wearer recording, only 3 of 599 sampled starting frames stayed within half a pixel for 250 ms across both eyes and all three tested depths. The recording sampled at roughly 54 ms intervals. This rules out assuming a stationary headset just because the visitor has let go of the stick.

The fixed-image experiment is a visual target for a stationary camera. For VR, keep the refined representation in scene coordinates and project it separately for both eyes on every frame. Additional work may wait for headroom. Drawing the current pose must never depend on completing that work. A comfort vignette is a separate user preference for artificial locomotion.

The [fixed-image experiment](PAINT-LAB.md) measures bounded work. The [world-space experiment](pose-live.md) separately compares both eye images with an independently projected and sorted reference while new geometry arrives. In the full tour, a 0.02° turn, a 0.25 mm world-space shift and the returns were tested at three levels of refinement. All 90 first-eye images matched fresh renders at the new pose byte for byte, including at the held intermediate level. The previous pose was distinguishable in every comparison. The [full-tour motion results](tour-micro-evidence.json) use independent desktop replays of the two captured eye matrices. Physical Quest frame delivery and comfort need a headset test.

## Reproduce

Run the isolated experiment with the included deterministic fixture using the commands in [PAINT-LAB.md](PAINT-LAB.md). To replay your own diagnostic export with matched eyes:

```sh
node repros/static-detail-paint/tour-replay.mjs <export-url> <results-dir> <pose.json> [more-poses.json ...]
```

Each pose packet contains the scene name (`scene`), optional viewpoint label (`viewName`), SOGS metadata URL (`source`), asset world matrix (`mesh`), captured performance preset (`settings`), effective selector settings (`actual`), and two eyes with `world`, `proj`, and `vp` arrays. The viewer must expose its diagnostics when opened with `?diagnostics=1`. The runner waits for the matching resident levels, saves the initial, quarter-painted, and complete images, and checks movement against fresh renders at the same refinement stage. It never writes to the tour. Timing samples in [tour-evidence.json](tour-evidence.json) are wall times to a GPU queue fence. The isolated lab reports hardware GPU times separately.

For the desktop feature check, build the viewer locally and use the real input path on your export. The runner serves the local viewer bundle only to its own test browser. Set `PAINT_CHECK_FRAME_MS=80` to repeat the sparse-callback comparison.

```sh
node repros/static-detail-paint/desktop-tour-check.mjs <export-url> dist <results-dir> "North Graveyard" "Hungars Aerial"
```

Use `live-visibility-check.mjs` to compare real desktop viewer builds against the same authored level-zero draw at a captured camera and during a five-second turn and sidestep. It opens an isolated read-only loopback server for the export, uses the normal viewer animation loop and records splat draw submissions. The moving image comes directly from the canvas at a reproducible pose about 200 ms into the turn. Captures compare RGB and luminance-gradient error on aligned 8%, 24%, 40% and 55% crops. The browser and GPU adapter are included in the results.

```powershell
$env:LIVE_VISIBILITY_REFERENCE_SCOPE = 'full'
node repros/static-detail-paint/live-visibility-check.mjs <export-dir> <baseline-build> <baseline-results> <pose.json> [more-poses.json ...]
$env:LIVE_VISIBILITY_REFERENCE = '<baseline-results>'
node repros/static-detail-paint/live-visibility-check.mjs <export-dir> <candidate-build> <candidate-results> <pose.json> [more-poses.json ...]
```

The default moving budget is 425,000 splats with adaptive detail off. Set `LIVE_VISIBILITY_BUDGET` to `pose` to use each packet's recorded budget on desktop. `LIVE_VISIBILITY_ADAPTIVE=on` enables the normal automatic detail controller under that configured budget. `LIVE_VISIBILITY_PRIORITY` can explicitly select `view` or `distance` for both runs. `LIVE_VISIBILITY_HOLD_MS` sets the stationary hold, which defaults to 12 seconds. `LIVE_VISIBILITY_ENABLED` can set the visibility-guided preference to `on` or `off` before the page loads.

Use `LIVE_VISIBILITY_PROFILE_GPU=1` in a separate run to measure the visibility compute pass on a timestamp-capable adapter. `LIVE_VISIBILITY_DEBUG_RANKS=1` adds source residency, chosen levels, visibility evidence, and source-range costs to each image capture. Keep private pose packets, frame traces and images outside Git.
