# Quest pixel-cost bench

Measures what one frame of a fixed splat set costs on a physical Quest 3 while one
output setting changes. The splat set, sort order, pose and eye resolution stay
fixed inside a run, and variants are run back to back in a single VR session.

## Run it

1. On the PC, from the repository root: `node repros/quest-pixel-cost/server.mjs`
   (loopback only; serves `test-output/claude-bench/site`, stores posted results in
   `test-output/claude-bench/results`, relays DevTools commands to the Quest tab).
2. Forward the ports: `adb reverse tcp:8765 tcp:8765` and
   `adb forward tcp:9222 localabstract:chrome_devtools_remote`.
3. Build the frozen level-0 viewer into the site folder and stage a scene:
   `python repros/quest-pixel-cost/stage-subset.py <export>/website <site>/north600k <anchor.json> --limit 600000`
4. Open `http://127.0.0.1:8765/index.html?scene=north600k&variants=inter,direct,direct:std2.2&sink=/sink&run=<id>&stage=6`
   in Quest Browser and press the button (or click it through the DevTools relay).
   The first run on a new origin needs the VR permission prompt accepted in the headset.

`inter` is Studio's VR output path (Three's half-float frame-buffer target plus an
output pass). `direct` draws straight into the XR projection texture, as stock Radix
does. `stdN` overrides `maxStdDev`. Each variant runs blank / frozen / frozen.

## How to read the numbers

Quest Browser issues a new XR frame roughly every 100 ms even when earlier frames are
still on the GPU. Above ~100 ms per frame the callback interval therefore plateaus and
a backlog builds, so the interval understates the cost. `gpuGapMs` is the spacing of
GPU queue completions in the second half of a stage, and `fenceEndMs` is how far the
GPU was behind at the end. Trust comparisons inside one run only: the same scene ran
about 1.5x slower on a low battery fed from a PC USB port than on wall power.

## Results, December 1, 2026 (Quest 3, 90 Hz, 1680 x 1760 per eye, on a charger)

North Graveyard marker pose, nearest captured level-0 leaves, CPU sort once. Values are
`gpuGapMs` medians in milliseconds for the two frozen stages of each variant; a blank
frame is 11.1 ms in every run. Variant tokens: `stdN` maxStdDev, `fovN` the XR layer's
`fixedFoveation`, `maN` minAlpha in 1/255 steps, `prN` maxPixelRadius, `blurN` blurAmount.

| Variant | 628,090 | 1,237,696 | 2,414,983 |
| --- | ---: | ---: | ---: |
| `inter` (Studio today) | 37.0-38.0 | 57.2-58.6 | 89.8-91.0 |
| `direct` | 28.9-30.3 | 52.3-52.7 | 133 with a 1.2 s backlog |
| `direct:std2.2` | 23.6-24.4 | 45.8-46.1 | 127-134 with a backlog |
| `direct:std2.0` | 22.6-23.0 | | |
| `direct:fov1` | 24.4-24.9 | | |
| `direct:fov1:std2.2` | 21.2 | | |
| `direct:fov0.5:std2.2` | 20.6-21.2 | | |
| `inter:fov1` | 37.2-38.2 | | |
| `direct:ma1` / `ma2` | 29.3-29.9 / 27.9-28.4 | | |
| `direct:pr128` | 28.3-28.9 | | |
| `direct:blur0.1` | 28.9-29.6 | | |

- Direct output removes a roughly fixed 5-8 ms per frame; it is not cheaper per splat.
  Near 100 ms per frame it falls into the backlog described above and looks worse.
- The XR layer's `fixedFoveation` works on the WebGPU projection layer, but only when
  splats are drawn straight into it. It does nothing on the intermediate path.
- `maxStdDev` is the only renderer setting with a large effect. `minAlpha`,
  `maxPixelRadius` and `blurAmount` move the frame by 5% or less.
- `rgba8unorm-srgb` is refused for WebGPU XR layers ("The requested colorFormat is not
  supported"), so a direct draw blends sRGB-encoded colours, as stock Radix does.
  Studio's intermediate path blends in linear light. The two will not look identical.
- Not yet checked: the picture cost of `maxStdDev` 2.2 and of foveation, and the look
  difference between the two blending spaces.

Raw results: `test-output/claude-bench/results/` (`north600k-k02`, `-s04`, `-f05`, `-c06`,
`north1200k-n03`, `north2m-m02`; `north600k-k01` is an earlier run on a low battery fed
from a PC USB port, about 1.5x slower throughout).

## In the tour viewer, December 1, 2026

Same export, North Graveyard start, headset resting, 1680 x 1760 per eye, 90 Hz, adaptive
detail on, 541,000 splats shown in both. Fresh XR frames over two 8 s windows each.

| Viewer | Fresh FPS | Median | p95 |
| --- | ---: | ---: | ---: |
| Packaged 7cad4939 viewer, `maxStdDev` 2.83 | 17.8 / 17.8 | 55 ms | 65-67 ms |
| Direct output, `maxStdDev` 2.2, foveation effective | 28.3 / 28.4 | 34-35 ms | 43-44 ms |

The test copy is `test-output/claude-bench/site/tour` (hard links to the packaged export,
new viewer in `index.html`, the packaged viewer in `index-old.html`, and its own
`config/tour.json` with `maxStdDev` 2.2). Do not edit hard-linked files in place.

The first VR handoff of the direct path drew the overlay as a second pass onto the XR
layer, which Quest Browser showed as a tiled, multi-frame picture. The overlay now shares
the scene's pass. Hungars Aerial on the same build: 26.7 fresh FPS before, 38.5 after,
with 187,000 and 193,000 splats shown.

What the remaining 34 ms is, toggled inside one North session at 544,000 splats: drawing
about 20 ms, GPU sort 3-4 ms, the live visibility selector 2-3.5 ms (while showing 35,000
fewer splats and no visible gain in a centre crop), spherical harmonics 1 ms, overlay 0.5 ms.

## Coarse levels at reduced resolution, December 1, 2026

In VR the tuner aims for the headset refresh rate, cannot reach it, and settles on the
coarsest full coverage: every North leaf at level 4. That field is what costs the time.
At the marker pose, with `direct:fov1:std2.2`:

| Set | Splats | Frame |
| --- | ---: | ---: |
| Six nearest leaves at level 0 | 357,114 | 11.0 ms (refresh-limited) |
| All 472 captured leaves at level 4 | 370,704 | 23.6-24.6 ms (62 ms on the old path) |
| The level-4 set at half eye resolution (`fb=0.5`) | 370,704 | 14.3 ms |

`far-layer.js` draws a second frozen set into a reduced stereo target and lays it under
the main set inside the main pass (`?far=<scene>` with the `farfull` or `farN` tokens).
Near level 0 plus the level-4 field, 727,818 splats:

| Far field | Frame |
| --- | ---: |
| Native resolution, same pass (`farfull`) | 30.7-32.7 ms |
| Half resolution (`far0.5`) | 22.2-22.6 ms |
| 0.35 resolution (`far0.35`) | 20.5 ms |

A headset screenshot of `far0.5` against `farfull` shows the far field slightly softer and
otherwise aligned. The staged level-4 set includes the six near leaves, so those are drawn
twice in this test; a real split must exclude them. This is a bench result only: Studio
still draws one collection at one resolution.

Headset pictures are checked with `adb shell screencap -p`, which captures both eye
buffers. `?loose` lets the bench run when the room is dark and the headset reports no
positional tracking.

## Headset detail experiment (branch `claude/two-resolution`)

Goal set by the owner: the look of level 0 in the headset at a usable frame
rate, from general techniques rather than per-scene settings. Benchmarks:
North Graveyard at its marker pose, and the church facade from the "Front"
view of Hungars Aerial (individual bricks should show). Floor: about 36 FPS.

What is in place, in the order it was built:

1. Automatic headset detail keeps whole-scene coarse coverage, ranks by
   distance without head-direction priority, and runs the measured-visibility
   allocation. The tuner does not cut below the 750k entry budget.
2. Level changes settle (`settleLevels` in `lodStream.ts`): 150 ms of
   uninterrupted request to refine, 2 s to coarsen; a shown level keeps the
   retain advantage; an outgrown plan keeps its priorities with every block
   drawn. Levels traded straight back in 3 s on a Quest 3 in North: walking
   597 -> 0, head turn 398 -> 0.
3. Far image (`xr-far-field.ts`): one projection and sort per frame. A
   one-thread compute pass divides the sorted order at the split depth and
   writes indirect instance ranges, so each splat's vertices run once. The
   far part is drawn at half resolution and composited under the main pass.
4. The split follows the surface on the head's forward axis (opacity binned
   by depth on the GPU), eased over a fraction of a second, between 0.5 and 3
   times the scene's LoD base distance.

Cost model, Quest 3, North, 750k budget, about 540k splats on screen, 36 ms:
vertex stage about 12 ms (23 us per 1000 visible splats, two views), fill
about 5 ms after the far image, projection and sort 2 ms, JavaScript 10 ms
(Radix issues one compute pass per collection object, 0.1 ms each; 30
objects), the rest fixed. Moving splats from full to half resolution no
longer changes the frame time: the vertex stage and JavaScript dominate.

5. Kept image (`planKept`, `drawKept`; opt-in with `farField.keep`, the
   image's scale). Beyond IPD / (2 x 1.5 px x pixel angle) from the head, about
   8 m at half resolution and 14 m at full, the range is drawn once for both
   eyes into a wider image around the head and reused; each frame re-projects
   it as a sphere at twice that distance, which covers the eyes' separation
   and the head's travel. It is redrawn when the head has moved the eyes'
   separation, turned past its 10 degree margin, or the scene changed, at most
   every 6 frames. Two cameras each seeing half the field let Radix's two-eye
   path draw it as one continuous image. Every division of the sorted order
   uses Radix's own sort keys (distance from the head); dividing by eye depth
   was not monotonic along the order and left holes.

   Quest 3 at 750k, standing: North 27.8 -> 32-35 FPS; Aerial overview 23.7
   -> 39 FPS with every splat in the kept image. In motion it redraws in one
   long frame (60-170 ms), 8-18 times in 4 s of turning or walking, so pacing
   is worse than without it. Raising the budget does not yet pay: at 1.5M with
   nothing drawn per frame a frame still takes 41 ms, because every shown
   splat is projected and sorted each frame and Radix issues one compute pass
   per collection object.

Next: (a) take the kept range out of the per-frame projection and sort, with
its own renderer over the full collection and the per-frame renderer over the
objects within the kept distance; (b) redraw it in slices of its sorted order
over several frames into a back image, and as a cube around the head so that
turning never redraws it; (c) nearer shells kept per eye, each redrawn at the
rate its parallax needs, so a standing viewer pays per frame only for what is
within a few metres; (d) count only per-frame splats against the budget.

Test pages on the owner's PC (`test-output/claude-bench/site/tour/`):
`index-best.html` is the build the owner called the best so far (commit
7340f92, branch `claude/headset-checkpoint-1`); `index-lab.html` is the
current experiment without the kept image and `index-kept.html` with it; `index-baseline.html` shows the flashing before step 2.
Headset measurements: `~/tools/vr.sh <page> <scene>` in the PC's Linux VM
(flashing, detail by level, FPS), `~/tools/split.js` (split depth).
