# Stationary Gaussian paint lab

This isolated WebGPU experiment checks whether two fixed views can gain detail across multiple updates while preserving the exact pixels of a single-pass splat render. A local North Graveyard finest-level SOG chunk supplies the measured capture. The seeded fixture runs on a clean checkout.

## Run

From the repository root, install its locked dependencies with `npm ci`. The default uses installed Google Chrome and a loopback server. Use `--channel msedge` for installed Edge or `--channel chromium` for Playwright Chromium.

```powershell
node repros/static-detail-paint/paint-check.mjs
node repros/static-detail-paint/paint-check.mjs --chunk "D:\path\to\North\0_0\meta.json" --width 1024 --height 1024 --out test-output/static-paint-lab/north-1024.json
node repros/static-detail-paint/paint-check.mjs --chunk "D:\path\to\North\0_0\meta.json" --width 1536 --height 1536 --out test-output/static-paint-lab/north-1536.json
```

Each invocation runs correctness checks, warms up a complete paint cycle, then runs eight timed trials. `--trials` accepts 1–40. The machine-readable result includes the scene fingerprint, adapter, visible splat counts, per-pass GPU and per-submit wall times, pixel comparisons and summarized trials. [Recorded measurements](paint-evidence.json) retain every measured submission as compact rows. Local tour data and images stay outside Git.

## What is drawn

- The project decoder reads the real centers, rotations, scales, base colors and opacities. The fixture generates 65,536 seeded translucent anisotropic Gaussians. Both paths project each 3D covariance with the perspective Jacobian, sort far-to-near per eye, then use premultiplied source-over blending on RGBA8 targets. The shader clips the Gaussian at three standard deviations. A pixel-space variance floor and a 32-pixel projected standard-deviation cap apply to both comparison arms.
- The camera frames the central 90% of the source bounds with a synthetic perspective. Parallel eyes sit 0.064 normalized scene units apart. This controls projection and overlap for the experiment. The actual walking pose, metric IPD, high-order spherical harmonics, tour overlays, XR swapchain, timewarp, tracking jitter and headset lens distortion are outside the measurement.
- The single-pass reference draws the entire visible sorted target into one texture per eye. The progressive path uses the same immutable target and a 4 × 4 grid. Each crossed tile receives the splat index in its original sorted order. A one-pixel conservative margin on the ellipse bounds prevents gaps. GPU scissors make the visible tile domains disjoint.
- Coarse stereo begins with every eighth source splat, selected by original ID. Each update draws at most 4,096 fine instances per eye into persistent transparent work textures. A completed tile replaces the corresponding coarse rectangle in both eyes together. Until then the previous display remains visible. Every update executes a full-screen textured draw per eye, including the settled case. This models a per-eye presentation cost. It uses ordinary offscreen textures.
- A changed pose retires the old generation. The experiment interrupts after the first complete tile, shifts horizontally by 0.14 normalized units, reprojects coarse geometry, and displays that view on the next update. It deliberately retries retired work and checks every output byte. A separate full-scene reprojection supplies the moved coarse reference.

## Recorded results

Desktop Chrome 158.0.8127.37, NVIDIA GeForce RTX 3090, driver 32.0.16.1088. WebGPU reported NVIDIA Ampere, a hardware adapter, and timestamp-query support. Each eye had the dimensions shown. Single-pass and tile submissions both include presentation. The GPU columns span the first pass start through the last pass end in each submit, including intervening tile copies. The cycle column sums only the refinement submits. All times are milliseconds.

| Input per eye | Mono single-pass median | Stereo single-pass median | Tile step p95 / max | Complete cycle median | Updates | Settled stereo median |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| North, 1024 × 1024 | 0.261 | 0.527 | 0.062 / 0.072 | 1.659 | 47 | 0.017 |
| North, 1536 × 1536 | 0.409 | 0.821 | 0.102 / 0.110 | 2.696 | 46 | 0.037 |
| Seeded fixture, 1024 × 1024 | 0.209 | 0.416 | 0.060 / 0.069 | 1.170 | 25 | 0.020 |

The real chunk contains 132,396 splats. At 1024 × 1024, 124,438 left-eye splats survived culling, and tile overlap raised the left-eye fine submissions to 136,810 instances. Across 376 stereo refinement submissions at this resolution, the 95th-percentile fenced wall time was 4.0 ms and the maximum was 4.3 ms. At 1536 × 1536, 368 refine submissions had 4.3 ms p95 and 5.2 ms maximum. Both capture runs had zero refinement-submit wall times above 11.11 ms. The separate motion and preparation work exceeded that interval.

Both completed eyes matched their respective single-pass references byte-for-byte in all three configurations. In the 1024 capture, replacing the first 256 × 256 tile changed all 65,536 left-eye pixels inside it. The entire image matched the expected fine-inside/coarse-outside composite. Swapping left and right reference images changed 950,702 of 1,048,576 pixels. Moving mid-refinement changed 832,619 left-eye pixels and matched the fresh coarse reference exactly. Retrying the retired generation changed zero pixels.

The second refine update revealed the first tile in each run. With one step on each 72 Hz refresh, 47 updates would take about 0.65 seconds after preparation, assuming every refresh has spare time. At 90 Hz the same count would take about 0.52 seconds. These are scheduling calculations. The experiment submits its next step after waiting for the previous submit to finish. Its back-to-back summed median wall time for the 47 updates was 146 ms.

## Costs that matter for a headset

A fixed desktop camera can stop drawing its fine image once complete. In the two-eye experiment each eye needs its own cache, and presenting both cached images still consumes GPU time. Moving the eyes changes the required pixels immediately. At 1024 × 1024 the raw RGBA8 stereo work and display-cache textures occupy 16 MiB together, plus 8 MiB for the two measured presentation outputs. At 1536 × 1536 those sizes rise to 36 MiB and 18 MiB. Geometry, tile lists and driver allocations add to that total.

For the 1024 capture, synchronous fine projection, binning and sorting took 122.8 ms for the first eye and 81.7 ms for the second, plus 8.4 ms of creating and filling GPU buffers across both eyes. Loading and decoding took 115.4 ms separately. The first correctly updated moving image took 54.1 ms from movement to fenced completion, including 49.2 ms preparing coarse geometry. These are single cold-path observations. They identify costs a production version would have to move off the frame path. A live, already resident, pose-correct renderer is a prerequisite for immediate fallback.

The instance cap bounds submitted vertices. Footprint coverage, blending, memory bandwidth, ongoing display work and GPU scheduling determine actual time. Tile-by-tile painting took more total GPU time than the single draw on this desktop, but reduced the measured peak refinement submit and allowed gradual replacement. The timestamp queries can be quantized. Fenced wall time includes browser/driver synchronization. Both measurements exclude XR compositor work. A physical headset run must establish whether any frame budget remains, how long a view stays reusable and how mobile tile attachment loads/stores behave.
