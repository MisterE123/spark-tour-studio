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
