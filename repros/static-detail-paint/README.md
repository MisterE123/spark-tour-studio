# Progressive detail while standing still

The question is whether a visitor can stop in front of the church or a marker, see finer nearby surfaces fill in, and immediately look or move elsewhere. A fixed desktop camera and a tracked headset have different requirements. In a headset the displayed camera must follow every new eye pose throughout refinement.

## Try the experimental viewer

Open a streamed SOGS scene in the experimental viewer and stop near a surface. **Settings → Display → Stationary detail** starts on in desktop and immersive VR. It works independently of **Automatically adjust detail**. For a comparison, toggle Stationary detail off and on from the same position. The wrist and browser controls share the preference, and an explicit opt-out survives a reload.

Desktop allows up to 8% extra geometry while stationary, capped at 32,768 extra splats. VR caps the extra geometry at 16,384 and admits up to 4,096 at a time after a still interval and a timely GPU completion. The viewer keeps the moving selection ready and draws both eyes from their current tracked poses throughout. Small head movements work during refinement. Resuming travel or turning beyond the still region returns to the moving selection on the first draw. Both policies also respect the available ranges and resident memory. They use WebGPU with GPU sorting. WebGL2 and explicit asynchronous CPU sorting retain ordinary streaming.

With desktop browser callbacks paced to about 12 FPS and automatic adjustment off, North Graveyard reached 31,939 extra splats and Hungars Aerial reached 21,239 during the observed stops. Both returned to zero stationary-only splats on their first moving frame. These are counts of additional displayed geometry, measured on desktop hardware with deliberately spaced callbacks. A separate software WebGPU test exercises backing off when queued work is unfinished and recovering from a failed optional chunk. [Earlier measurements with automatic adjustment on](desktop-evidence.json)

The **VR movement comfort shield** also starts on in the experimental viewer. During continuous virtual motion, it darkens the outer edges while leaving the center clear. Turn your head while standing still to check that the edges stay clear. You can switch it off in the wrist menu under **Settings → Movement** or in the browser's VR settings. The browser remembers that choice.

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
