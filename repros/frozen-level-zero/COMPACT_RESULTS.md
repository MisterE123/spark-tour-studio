# Compact level-zero rendering on Quest 3

This lab sends a smaller input collection to the stock Radix sorter and projector. Lowering the accumulated-opacity cutoff preserved lettering and roof edges at the recorded Hungars views while reducing native frame time. The visual cost depended on the surface. At 50% the marker remained legible, while grass and soil visibly lost texture. At 70% the Roman Parish chapel showed mottling around its shaded arch. The flowers and stonework elsewhere stayed recognizable.

## Native frame delivery

Each cell gives the median application callback interval in milliseconds in two separate visible blocks. The headset ran at 90 Hz with 1680 × 1760 pixels per eye. A 90 Hz application has 11.1 ms per frame. The renderer used the current tracked pose in both eyes. Masks were prepared offline and stock CPU sorting ran once per trial. Intervals include the cost of serving both eyes. They do not measure the panel refresh rate or motion-to-photon latency.

| Accumulated opacity | North Graveyard | Hungars Aerial | Roman Parish |
|---|---:|---:|---:|
| Full level 0 | 391 / 393 | 515 / 515 | 899 / 877 (incomplete control) |
| 99.9% | 160 / 159 | 295 / 295 | — |
| 99.5% | 141 / 140 | 276 / 276 | — |
| 99% | 132 / 132 | 266 / 266 | — |
| 97.5% | 124 / 121 | 250 / 250 | 361 / 360 |
| 95% | 100 / 105 | 235 / 235 | — |
| 90% | 100 / 100 | 217 / 218 | — |
| 85% | 100 / 98 | 205 / 204 | — |
| 80% | 92 / 95 | 193 / 194 | — |
| 70% | 81 / 83 | 176 / 176 | 255 / 263 |
| 60% | — | 159 / 161 | 242 / 242 |
| 50% | 63 / 67 | 144 / 145 | 218 / 217 |

Both Roman Parish full-detail visible blocks and the projection-only block completed. Android subsequently terminated Quest Browser for low memory before the final blank control was recorded. The two completed compact trials in that session have their own blank controls. North had one discarded follow-up run after room tracking shifted the reference by 2.24 m. The stationary benchmark now waits for stable tracking before calibration and checks the distance and rotation from that anchor through the session.

The North 60% input count and both-eye images were verified. Its immersive timing was excluded after tracking moved the headset reference. The North 70% and 50% entries have valid immersive controls.

## Image comparison

Each pair was rendered with the same stock sort, scene transform, SH color, pose and eye resolution. On desktop WebGPU, submitting every original input through the new indexed path and restoring the ordinary full collection both reproduced the reference exactly in both eyes. The original North and Aerial reference inputs contained 10,663,728 and 9,410,283 splats respectively. The published Roman Parish camera contained 23,180,275 including the original environment. Expanding its frustum by the configured maximum splat footprint brought that to 25,589,441 and changed zero reference pixels in either eye.

| Cutoff | North inputs | Aerial inputs | Roman inputs |
|---|---:|---:|---:|
| 97.5% | 2,430,239 | 4,549,699 | 9,439,706 |
| 90% | 1,918,560 | 4,037,735 | — |
| 70% | 1,345,123 | 3,340,448 | 7,226,843 |
| 60% | 1,157,535 | 3,058,133 | 6,614,933 |
| 50% | 992,953 | 2,771,135 | 5,966,149 |

At 97.5%, fewer than 0.03% of pixels in either eye differed by more than 8/255 in any RGB channel in all three fixed views. At 70% the worst-eye fractions were 9.8% in North, 7.1% in Aerial and 6.6% in Roman Parish. These percentages describe pixel differences. A visibly darkened arch and a small change across a patch of grass can score very differently from how a visitor rates them. The whole-image metrics include the Aerial sky. The Aerial visual review used the church roof, brickwork and vegetation.

On the physical Quest GPU, a separate native-size stereo image comparison used the 97.5% Roman Parish image as its reference. The mean RGB channel differences across both eyes were 1.49/255 at 70%, 2.53/255 at 60%, 3.82/255 at 50%. Returning to 97.5% reproduced both original eye images exactly. These are offscreen image measurements. The table above used immersive frames.

## Turning and repainting

Four actual headset poses from North Graveyard span 2.77 seconds near the Nannie Wilkins Roberts marker. The first and last poses differ by 7.25 cm and 34.1°. The full reference contains the union of visible leaf ranges at all four poses. At each pose both images are freshly projected and sorted. The compact version keeps the visibility mask from the first pose. At the final pose it omits whole trees exposed by looking up. At 97.5%, 37.48% of left-eye pixels and 33.00% of right-eye pixels differed by more than 8/255. Recomputing the mask at the last pose reduced these fractions to 0.028% and 0.026%. The full final-pose reference images matched byte-for-byte across both runs.

A production tuner could vary the cutoff while the selection covers the view. A turn or lean can expose new surfaces at any cutoff. Those surfaces need an immediately available moving representation while fine visibility is refreshed. The exact offline stereo visibility pass took 17.51 seconds on the desktop for the final marker pose. In the Aerial Quest sweep, switching a prepared mask from 70% to 60% took about 131 ms to build and assign the indexed collection, followed by upload and sorting work. A live implementation would need to keep this preparation off the headset pose update path.

These timings compare representations of level 0. All source SOG chunks used for a trial were resident before timing, and the original arrays stayed resident. Bandwidth, low-spec laptop frame time, motion comfort and an integrated Studio adaptive policy were outside this measurement.

[Full measurements](compact-measurements.json) · [Reproduction instructions](README.md#compact-input-benchmark)
