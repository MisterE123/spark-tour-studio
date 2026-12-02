# Visibility-guided detail

The experimental Studio can spend more of the existing draw budget on the surface a visitor is facing, including during movement. On the North Graveyard replay the marker inscription became readable during the turn. The church facade in Hungars Aerial improved in patches. Its brickwork still showed substantially more detail in the full level-zero reference.

To compare, re-export an existing streamed SOGS tour. Open **Settings → Display → Visibility-guided detail** in the browser or use the wrist setting in VR. Leave the preset and eye resolution fixed. Look at the same surface, compare the switch off and on, then turn away and back. **Stationary detail** independently spends additional budget after movement settles. Both options start on in this experimental build.

## What the viewer measures

The EWA renderer already projects the selected splats for each eye. A WebGPU compute pass samples those projections and accumulates opacity in a 96 × 64 grid per eye. It reads back one packed depth pair per cell (24 KiB per eye). This is a bounded estimate of surfaces and occlusion. The offline lab exhaustively evaluated individual pixel contributions and could select individual splats. Its 17.5-second reference calculation is absent from the live draw loop.

Resident source files get geometric bounds per 128 original splats. The pager can drop guarded offscreen ranges before Radix sorts and projects them. Dropping a hidden range requires conservative opacity evidence in both eyes and a tightly matching pose. On a small head movement the pager restores hidden ranges as soon as the evidence expires. Larger motions restore ordinary coverage while fresh plans are computed. Frame submission uses the latest camera. A static image is never substituted for either eye.

The pager can direct up to 18% of its selected budget toward completing up to four measured central surfaces at the finest available level. Other areas retain a representation. The authored level range and distance cap still apply. While a requested file streams, some donors can soften before the focal replacement arrives. On WebGL or with CPU sorting, ordinary streaming remains available. No change to the SOGS file format or upstream Radix is required.

When automatic detail is enabled, sustained frame pressure can lower the opacity criterion from 90% through 80%, 70% and 60%. This controls which already-covered regions qualify for omission. Surface grouping, available detail and the draw budget still determine what reaches the frame.

## Replays on real scenes

The aligned desktop replays used the original tour assets, normal viewer animation callbacks, a 960 × 960 viewport, an RTX 3090 and the same camera at each checkpoint. The reference used the entire authored level-zero collection. The moving frame was captured during a five-second turn and sidestep. Error is RGB root-mean-square error against that reference on the central 24% crop, measured on an 8-bit channel scale. Lower is closer.

| Scene and configured budget | Previous Studio, moving | Experimental, moving | Previous Studio, 12 s at rest | Experimental, 12 s at rest |
| --- | ---: | ---: | ---: | ---: |
| North Graveyard, 425,000 | 29.43 | 9.78 | 3.75 | 0.36 |
| Hungars Aerial, 425,000 | 17.58 | 16.41 | 3.08 | 0.61 |
| Hungars Aerial, 173,145 | 25.29 | 22.82 | 21.67 | 15.40 |

At the 425,000 moving checkpoint, North submitted 422,822 splats with 15,065 at level zero. Aerial submitted 420,598 with 85,099 at level zero. With the smaller Aerial budget, 13,038 reached level zero. Some of these counts belong to broad background leaves. The changed source IDs also confirm proper foreground upgrades on the marker and church. Image error on the wider 55% moving crop improved from 25.40 to 13.33 at North and from 21.93 to 20.70 at Aerial. On Aerial the innermost 8% crop was slightly worse during the turn. The benefit depends on which surfaces compete for the budget.

Automatic detail received a separate Aerial comparison. An earlier policy sharpened brickwork but allowed a foreground region to drop from level 2 to level 6, producing a gray veil across the road. The final policy preserves the ordinary fit across the image and protects regions that straddle either eye plane from donating budget. The veil disappeared in the matched image. After four seconds at the anchor, central error decreased from 3.09 to 0.64 and wide error decreased from 14.23 to 13.72. During the turn the central result improved from 11.19 to 10.50. The close-up images use the same adaptive controller and draw budget in both builds.

Moving draw intervals were about 16.8 ms at the 95th percentile in the 425,000 desktop runs. The 173,145 run restricts the workload on the same desktop GPU. It cannot establish a Quest frame rate or wearer comfort. Original-resolution views, source images and device logs stay in the local test output.

The [replay instructions](README.md#reproduce) describe the reference and build switches. The [offline compact experiment](../frozen-level-zero/COMPACT_RESULTS.md) separately records physical Quest timings for precomputed masks.
