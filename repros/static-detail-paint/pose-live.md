# Keeping head motion live during refinement

This WebGPU prototype retains Gaussian geometry in world coordinates as finer groups arrive. It draws each eye with the newest head pose on every submitted frame. Delaying finer detail can leave the geometry coarse, while the stereo view continues to follow head motion.

## Reproduce

Run from the repository root after `npm ci`, with local Chrome installed. `--channel msedge` also accepts installed Edge. The fixture is generated from a fixed seed.

```powershell
node repros/static-detail-paint/pose-live-check.mjs --repeats 10
```

The full JSON goes to `test-output/static-paint-lab/pose-live.json`. [Recorded measurements](pose-live-evidence.json) include every evaluated eye, pose and refinement transition, plus all 240 measured stereo submissions.

## Geometry, projection and ordering

The fixture starts with 2,048 resident parent splats. Each admission uploads 512 child splats (24 KiB) to a preallocated GPU buffer. On that update, 128 parents are replaced by four children each. The test verifies the GPU-generated IDs contain exactly one representation of every group with no duplicates. It evaluates motion at all-coarse, halfway and fully refined stages, and alternates yaw on all 16 admission frames.

On every submit, the CPU writes 32 bytes of camera and selection parameters to each eye's uniform buffer. A compute pass evaluates current eye-space depths and sorts active splats back to front on the GPU using a bitonic sorting network. The vertex shader projects each Gaussian's rotated 3D covariance with the current eye transform. The fragment shader blends translucent Gaussian footprints on a newly cleared RGBA8 per-eye target. Cached color never enters this rendering path. There is no per-motion CPU projection, binning, sort or draw-order readback in the measured path.

The validation path reads back the first submitted image and the IDs from each GPU sort. It separately computes every projection and a stable far-to-near sort on the CPU in double precision, then rasterizes those independently projected ellipses with the stationary lab's shader. That reference, opposite-eye images, the prior pose and exact origin returns all participate in the checks. The CPU reference work and comparison readbacks run outside the measured frames.

## Micro-motion results

The cameras are 64 mm apart. Each eye renders 768 × 768 pixels. The sequence tests original pose, ±0.02° yaw, return, ±0.25 mm horizontal displacement, return, and combined yaw and displacement.

- At half refinement (5,120 active splats), the first +0.02° yaw frame changed **490,943 left-eye and 492,290 right-eye pixels** of 589,824 each. The independent reference disagreed on 633 and 652 pixels respectively, by at most two channel values out of 255. Rerunning the double-precision reference ordering shows 3,157 of 5,120 left-eye IDs changed rank from origin to +0.02°.
- The first +0.25 mm translation changed **412,677 left-eye and 413,325 right-eye pixels** relative to the origin. The independently projected reference differed on 430 and 388 pixels. Both returns to the stored origin reproduced every original byte at every tested detail level.
- Across 80 eye comparisons, including the 16 admissions and held-detail poses, the largest reference error was **2/255**. The largest disagreement count was 847 pixels (0.144% of an eye). The GPU's single-precision depth keys occasionally tied points that the double-precision sort distinguished. The largest measured adjacent depth inversion was 0.000000197 m. At most six IDs per eye differed in rank from the reference. The test verifies complete membership independently of rank.

## GPU and frame cost

Chrome 158.0.8127.37 ran on a non-fallback NVIDIA GeForce RTX 3090. The figures include sorting and drawing both eyes. Each stage used 80 stereo submissions across ten repeats of the pose sequence. Table entries are milliseconds.

| Active splats | Median GPU span | p95 GPU span | Maximum GPU span | Median GPU sort | Median GPU draw | p95 CPU encode | p95 fenced wall |
| ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 2,048 | 0.265 | 0.273 | 0.275 | 0.217 | 0.043 | 0.200 | 4.0 |
| 5,120 | 0.353 | 0.357 | 0.368 | 0.301 | 0.047 | 0.200 | 4.1 |
| 8,192 | 0.796 | 1.738 | 2.575 | 0.649 | 0.135 | 0.200 | 5.1 |

The maximum fenced wall time was 6.0 ms across all 240 samples. GPU timestamps span the first sort pass through the last eye draw. The writes issued through the queue before that first pass fall outside the GPU span. The fenced wall includes command encoding, uniform writes, submission, completion and browser synchronization. On the 16 moving admission frames, the maximum GPU span was 0.377 ms. These tests serialize one frame at a time and draw directly into offscreen eye textures.

The fine frame still sorts and rasterizes all active Gaussians every update. The persistent work is retaining, uploading and selecting world-space detail. The tradeoff differs from a stationary desktop color cache, which can present an already completed eye's pixels. A production headset renderer needs to cap active geometry and blended pixel coverage and reserve time for tracking, overlays and the compositor. These timings come from a small seeded scene, a discrete desktop GPU and a simple comparator-based sorter. Mobile GPU cost, actual compositor deadlines, arbitrary 6-DoF camera paths, near-plane crossings and full-tour ordering remain unmeasured here.
