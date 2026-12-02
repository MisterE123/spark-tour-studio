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

Tried and withdrawn: a kept image for the distant range (commit 0dc04d0).
Beyond IPD / (2 x 1.5 px x pixel angle) from the head, about 8 m at half
resolution, the range was drawn once for both eyes into a wider image and
re-projected each frame, redrawn when the head moved or turned past a margin.
Standing still it measured North 27.8 -> 32-35 FPS and the Aerial overview
23.7 -> 39 FPS, and screenshots matched direct rendering. In the headset the
owner found that it visibly removed the stereo depth of the surroundings,
that geometry flashed at redraws, and that the single-frame redraws (60-170
ms, 8-18 in 4 s of turning or walking) were sickening. A one-pixel disparity
bound is not where stereo depth stops being seen. It also did not open the
way to larger budgets: at 1.5M with nothing drawn per frame a frame still
took 41 ms, because every shown splat is projected and sorted each frame and
Radix issues one compute pass per collection object. One finding from it is
kept: divisions of the sorted order use Radix's own sort keys (distance from
the head), since eye depth is not monotonic along that order.

JavaScript per headset frame, measured by wrapping calls on the Quest 3
(North, 750k, 29 objects, about 12 ms): Radix projection 3.7-4.5 ms, of which
34 `renderer.compute` calls take 3.8 ms (36 command submissions, 259 uniform
uploads); the main render 3.2 ms, of which the 69 visible menu and marker
meshes take about 1.9 ms; stream update 1.2 ms; XR indicators 0.7 ms; view
data 0.7 ms; menu hit test 0.6 ms; bubble visibility 0.5 ms (135 calls).
No single item is large. Batching the per-object projection passes needs a
compute program per object, because one pass cannot give each dispatch its
own uniform values; the saving is about 1.2 ms.

Open directions: fade level changes; cut the per-frame cost that does not
depend on what is drawn (per-object compute passes, the vertex stage at 23 us
per 1000 visible splats); spend the budget where the head is facing now that
level changes settle; port settling and the far image to the desktop path.

## Snap turns and the Aerial overview, December 2, 2026

Owner's headset findings on the experimental build: a snap turn blurred
everything and then redid the fine detail, and the church in the Aerial
overview looked blotted.

Snap turn (30 degrees, North, Quest 3). A turn of 12 degrees or more was
treated as a new view: levels switched at once, without the settling or the
held-level advantage, while the visibility plan was still the old view's.
Surfaces that stayed in view fell to 38-54% of their splats and recovered in
0.3-0.6 s. Without head-direction ranking a turn in place leaves every surface
at its distance, so it now settles like any other motion: 97-100% held.

Distance scale. PlayCanvas's rule scales LoD distance by the field of view
against 45 degrees, which gave 2.67 in the headset: level 0 only within 1.9 m
in North and 9 m in Aerial. By pixels the headset is not that coarse: about
750 pixels per radian at the centre of an eye's image against 1300 for a
45-degree view 1080 pixels tall, a scale of 1.75. Stereo views use the smaller
of the two scales, so a small eye image (the 320 x 240 check fixtures) keeps
the field-of-view rule. At a
binding budget the fit is unchanged; what moves is how far out a central
visible surface may be upgraded to level 0 (2.9 m in North).

The church. From the overview it is 50-75 m away: 21 leaves at level 3, about
6k splats for the building (62k at level 2, 213k at level 1). The pass that
makes a looked-at headstone sharp (`visible-upgrade.ts`) upgrades a central
measured surface only to the finest level, and only where its distance allows
that level, so the church never qualifies. `central-allowed-level.patch`
lets a central surface take the finest level its distance allows, after the
full-detail candidates. With the church centred at 57 m it put 11-12 of the
21 leaves at level 2 (7k -> 29k splats). It is not applied: about 220 leaves
have central support in that view, their support changes with every plan, and
the set that fits the 18% budget share keeps changing. Standing still: 214
level changes and 59 straight back in 3 s, 20 FPS instead of 26, up to 1.2M
shown. North was unaffected (level 0 kept, 28.3 FPS). It needs the chosen set
to persist between plans before it can ship.

Two other allocations were simulated from the live tree and not built. Ordering
the budget fit by each leaf's decimation relative to its own level 0, per
distance, put the whole church at level 2 at the same budget, with 40% more
splats in view. Ordering by absolute spacing from bounding-box area sent the
budget to sparse distant leaves instead; box area is too poor a proxy.

## Desktop tuner on a slow device, December 2, 2026

Stand-in for a weak laptop: the Quest 3's own 2D browser (1280 x 670), North
Graveyard, 4M authored budget, 60 FPS target. Completed draws, fixed budgets:

| Budget | Drawn | Frame |
| --- | --- | --- |
| 4.0M | 3.35M | 100 ms |
| 3.0M | 2.55M | 82 ms |
| 2.25M | 1.96M | 69 ms |
| 1.5M | 1.29M | 55 ms |
| 1.0M | 0.91M | 45 ms |

That is about 28 ms fixed plus 21 ms per million splats drawn, the same
per-splat cost as the headset's vertex stage.

Before these changes the tuner stayed at 4M and 10 FPS in a freshly opened
scene. It tried its first cut while the scene was still streaming in, so the
frames after the cut drew more than the frames before it, the cut looked
useless, and the rejection blocked further tries. Three changes:

1. A cut is measured against the splats drawn. It is graded only when the
   drawn count is steady, taken from the drawn count when the scene is
   smaller than its budget or has not reached it, asked for a gain in
   proportion to what it removed, and withdrawn without a verdict if the
   scene grew underneath it.
2. An accepted cut gives the cost per splat on this device, and the next cut
   is sized from it. North: first cut at 19 s (to what was drawn x 0.75),
   second at 27 s straight to the floor, 44 ms from 33 s on.
3. The budget a device sustained carries into the next scene and into
   changed settings. Hungars Aerial then opened at 1M and 21-42 ms instead
   of streaming to 4M first.

Not done: the stream fills to the full budget before the first cut, so the
first scene still spends about 20 s near 10 FPS. Frame time against drawn
count during that fill already gives the cost per splat on this device, but
on a quick device the same frames are slowed by uploads rather than by
splats, and a cut decided from them would lower detail there for no reason.
Waiting for a steady count also stops such cuts, which the old tuner could
make.

## Unfinished experiments and next steps, December 2, 2026

Where the renderer work stopped when it was merged to main, most valuable
first. Quest 3 figures at the 750k headset budget: North 26-29 FPS, Hungars
Aerial 25-27 FPS. The 36 FPS floor was not reached.

1. **Sharpen the subject of a wide view (the church in the Aerial overview).**
   `central-allowed-level.patch` works in principle and is unstable; see the
   section above. Next: keep a surface in the upgraded set from one plan to
   the next while it still has central support, admit new ones only as the
   budget share frees, then re-measure. Expect about 12% more splats drawn.
   The church needs about 56k more splats for level 2 and 207k for level 1.
2. **Re-import scenes without headset overview tiers.** North's coarsest
   level is 750k, the whole headset budget, and about 675k of what is shown
   sits there. A content change, not code. Measure North after re-import;
   expect more detail in view and a frame rate nearer Aerial's.
3. **Order the budget fit by loss of captured detail.** Simulated only: rank
   each leaf's next level by its decimation relative to its own level 0, per
   distance. It moved the whole church to level 2 at the same budget and drew
   40% more in view. It favours densely captured surfaces, which is usually
   the author's subject. Needs the budget counted on what is drawn.
4. **Count the budget on drawn splats.** A frame costs about 23 us per 1000
   splats drawn; splats outside the view cost little. The budget counts both,
   so every change that moves splats into view also lowers the frame rate.
5. **Per-frame JavaScript, about 12 ms of a 35 ms frame.** No single large
   item. Per-object projection passes (about 1.2 ms to gain, needs a compute
   program per object), 69 menu and marker meshes (about 1.9 ms), then
   sub-millisecond items.
6. **Fade level changes** instead of switching them. Not started.
7. **Desktop.** The half-resolution distant image and level settling are
   headset-only. The tuner still lets the first scene stream to its full
   budget before the first cut (about 20 s near 10 FPS on the slow stand-in).
   On a display capped below the target rate it tries one cut per scene and
   restores it. The pixel-density distance scale is stereo-only; applying it
   to desktop changes the selections the check fixtures expect.
8. **Small residue.** With the headset resting on a table, 1-2 distant leaves
   still trade straight back per 3 s standing in North, with or without the
   last changes. The headset's stationary refinement (`xr-detail.ts`) only
   exchanges, once a second, whenever frames are slower than the display,
   which is always at these frame rates.

Not to retry: the kept (cached) distant image. It removed stereo depth and
hitched.

Test pages on the owner's PC (`test-output/claude-bench/site/tour/`):
`index-best.html` is the build the owner approved on 2 December (far image
with exact ranges and the facing split; branch `claude/headset-checkpoint-2`
with `farField.keep` unset); `index-lab.html` is the current experiment; `index-baseline.html` shows the flashing before step 2.
Headset measurements: `~/tools/vr.sh <page> <scene>` in the PC's Linux VM
(flashing, detail by level, FPS), `~/tools/split.js` (split depth).
