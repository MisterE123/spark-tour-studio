# Progressive detail while standing still

The question is whether a visitor can stop in front of the church or a marker, see finer nearby surfaces fill in, and immediately look or move elsewhere. A fixed desktop camera and a tracked headset have different requirements. In a headset the displayed camera must follow every new eye pose throughout refinement.

## Try the experimental viewer

In a desktop browser using WebGPU, enable **Automatically adjust detail** in Display settings, open a streamed SOGS scene, and stop moving. The viewer progressively replaces nearby visible ranges with finer geometry when it can do so within the resident-memory limit. It keeps the moving selection ready. Moving, turning, or changing the projection interrupts the extra work. Refinement also works with widely spaced frames. With the visitor's camera free, Walk or Drone is easiest to test.

This first desktop policy allows up to 8% extra geometry while stationary, capped at 32,768 extra splats and further limited by the available ranges, cadence, and resident data. The authored moving budget can already be exceeded by the scene's unavoidable coarse coverage. WebGL2 and asynchronous CPU sorting continue with ordinary streaming. The headset world-space painting path is a research comparison; enabling automatic detail in VR retains the existing headset policy.

With browser callbacks paced to about 12 FPS in the built desktop viewer, North Graveyard reached 31,939 extra splats and Hungars Aerial reached 14,820 during the observed stops. Both returned to zero stationary-only splats on their first moving frame. The automatic budget can change during a stop, so additional detail varies. The test used desktop hardware with deliberately spaced callbacks. A separate software WebGPU test exercises backing off when queued work is unfinished and recovering from a failed optional chunk. [Desktop measurements](desktop-evidence.json)

The optional **VR movement comfort shield** is available in the wrist menu under **Settings → Movement** and in the browser's VR settings. During continuous virtual motion, it darkens the outer edges while keeping the center clear. Physical head turns alone leave it off. The preference starts off and is saved on the visitor's browser.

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
