# Frozen level 0 on Quest 3

This standalone viewer imports Studio's pinned Radix backend, SOG decoder, WebGPU XR output and stereo camera handling. It has no tour UI, physics or navigation. Private scene data and generated builds belong outside Git.

## Hardware result

At the recorded North Graveyard pose, 472 leaf boxes intersected either eye (10,663,728 level-0 candidates out of 14,973,026). At the recorded Hungars Aerial pose, 1,871 boxes intersected either eye (9,410,283 out of 13,996,173). Individual splats in those boxes can miss the screen or be occluded. Both scenes had an empty environment reference.

| Quest 3 at 90 Hz, 1680 × 1760 per eye | North Graveyard | Hungars Aerial |
| --- | ---: | ---: |
| Frozen full draw, median callback interval, two runs | 395 / 392 ms | 519 / 513 ms |
| Project the retained splats with the instanced draw suppressed | 46 ms | 131 ms |
| Blank stereo, first / final control | 11 / 11 ms | 11 / 11 ms |

The loader verified the full target count and zero pending jobs before entry. Each native session sorted once. Both frozen repeats kept the same order and collection and submitted splat draws. Each eye still used its current tracked pose. These are short desk runs and app callback intervals, not compositor measurements or isolated GPU kernel timings. Small samples and queued work during transitions make subtracting phases unreliable. The application-frame budget was 11.1 ms. This full-draw condition was unsuitable for a worn trial.

## Sort direction and visibility experiment

The vendored CPU and GPU paths encode head-relative distance into keys whose ascending order places far splats first. The draw consumes indices in order. Its premultiplied source-over blend puts each nearer layer over the color already accumulated. For valid indices, a reverse traversal visits precisely the reverse order, including ties. A visibility pass can consume this order and a stable filter can preserve the original order for drawing.

The desktop WebGPU replay used the captured stereo pose and lenses. It read both eyes' **actual Radix EWA projected words** and traversed the original ordered list nearest first. At every native pixel center it evaluated the Gaussian footprint, its alpha cutoff, and remaining transmittance. A splat survived if it still covered at least one pixel in either eye above the remaining-transmittance threshold. The original Radix draw then rendered the retained indices in original far-to-near order. Each eye's reference, filtered and restored image used the same pose and RGBA8 sRGB target. The restored reference matched every RGB channel in both scenes.

| Captured pose | Either-eye pixel hits before occlusion | Retained at 99% opacity | Retained at 99.9% opacity | Already-filled fragment contributions at 99.9% |
| --- | ---: | ---: | ---: | ---: |
| North Graveyard | 8,888,474 | 2,705,413 | 3,409,877 | 50.3% |
| Hungars Aerial | 8,608,250 | 4,786,057 | 5,207,710 | 47.8% |

At 99.9%, across both eyes combined, 367 of 5,913,600 North pixels and 847 of 5,913,600 Aerial pixels differed by more than 2/255 in any RGB channel. The maximum difference was 8/255 for each scene. At 99% the maximum was 15/255 for North and 11/255 for Aerial. These are fixed-pose image comparisons. The percentage of fragment contributions behind filled pixels is an opportunity estimate, not a measured frame-time saving. A pixel test during blending alone also leaves the upfront projection and sort intact.

A production prototype should measure the full cost of visibility discovery, compact **before repeated projection**, and retain guard coverage for motion and disocclusion. An online tile renderer that stops blending saturated pixels would change Radix's rendering path. This lab uses the existing dependency.

## Reproduce locally

1. While each source tour scene is presenting in immersive VR, evaluate `capture-anchor.js` in its diagnostics tab. Save the returned objects as `frozen-north-anchor.json` and `frozen-aerial-anchor.json` in a private directory. The script reads the live camera and leaf bounds.
2. From the repository root, bundle this entry with Vite. Use a fresh absolute output path. Then run the staging script. It copies the selected original file ranges by referring to the untouched original channel bytes. Same-volume files are hard-linked, so treat staged assets as read-only.

   ```sh
   node --input-type=module -e "import {build} from 'vite';await build({root:'repros/frozen-level-zero',configFile:false,base:'./',build:{outDir:process.argv[1],emptyOutDir:false,target:'esnext'}})" "<absolute output directory>"
   python repros/frozen-level-zero/stage.py "<source export>" "<output directory>" "<private anchor directory>"
   ```

3. Serve the output through trusted HTTPS. Open `index.html?scene=north` or `index.html?scene=aerial` on the Quest. Leave it tracked and stationary. Enter VR when the page reports the data resident. The lab aligns the XR rig to the saved head pose and matches the authored eye separation. Inspect `window.benchmark` for actual frame intervals, eye sizes, anchor alignment, sort count, draw counts and errors.
4. For the contribution and image check, open the same entry on a WebGPU desktop browser with `&analysis`. Wait for `window.benchmark.phase === 'analyzed'` and read `window.benchmark.contributions`. Visibility analysis runs offline and models ordinary level-0 opacity and the EWA projection used by these two captures.

See [recorded measurements](measurements.json) for both passes, including per-eye pixel errors and headset sample counts. The output includes the Radix MIT license, SOG adapter attribution and Three.js notice.

## Compact input benchmark

[Quest measurements and motion results](COMPACT_RESULTS.md) include the cutoff sweeps and the Roman Parish memory limit. The public scene is the Roman Parish scan by Andrii Shramko, served by PlayCanvas and listed in the [Radix SOG example catalog](https://sparkjs.dev/radix/examples/sogs/catalog.ts.html).

The standalone lab can submit individual retained **source** indices before Radix sorts and projects. It reads the resident objects’ actual range tables, maps the stereo visibility mask back to each source file, and preserves the file’s transform and spherical harmonics. The mask records the first cutoff that needs each splat. Once prepared, one mask supports the entire cutoff grid. The reference, restored reference, and a compact identity mapping provide independent checks of the remapping and image comparison.

1. Bundle and stage the two private scenes as above. To add Roman Parish, run `node repros/frozen-level-zero/stage-roman.mjs <staged-root> <north-anchor.json> <download-cache>`. The staging script verifies the public PlayCanvas files against the supplied lock. It includes the original environment and uses the published Roman Parish camera with the recorded Quest optics.
2. Serve the staged root on a loopback HTTP origin, or use trusted HTTPS. Run `node repros/frozen-level-zero/run-desktop.mjs <base-url/> <staged-root> <results-dir> north` and repeat for `aerial` and `roman`. The desktop WebGPU runner prepares the binary mask, verifies the projected compact count and writes native-size per-eye PNGs and pixel errors. To render a subset of cutoffs with an existing mask, append `--reuse-mask 60 70 97.5`. To prepare the mask alone, append `--prepare-only`. Keep the rank metadata and binary together in the scene directory.
3. With a stationary, tracked Quest connected through ADB, run `node repros/frozen-level-zero/run-quest.mjs --url <benchmark-index-url> --cutoffs off,70,50,97.5,60 --images north:sweep aerial:sweep roman:sweep`. For HTTP, use a numeric loopback address such as `http://127.0.0.1:63942/index.html`. ADB reverse forwards that port to the host. The runner checks real stereo viewports, a valid frozen sort, projected input counts and actual draws. Each cutoff gets two timed visible blocks plus blank and projection-only controls. The separate post-session image check compares fixed stereo poses on the Quest GPU.
4. To reproduce the motion study, use `stage-motion.mjs` to stage the union of the recorded poses’ visible leaves in a separate copy of the viewer. Run `run-motion.mjs <base-url/> <staged-root> <results-dir> 70 97.5`. Repeating with `--refit=9094` recomputes visibility at the final recorded pose. Both reference and compact are drawn with the current pose and the stock sort.

The native interval measures delivery of application frames. The mask preparation is offline. The benchmark keeps all source arrays resident to isolate rendering cost, so a smaller submitted count does not establish a reduction in network traffic or resident scene memory.

For a device that runs out of memory on full level 0, the runner also accepts `--images-only --image-ref 97.5 --image-cutoffs 97.5,70,60,50,97.5`. This checks relative image changes on that device against the declared 97.5% reference. Keep the independent full-detail desktop comparison with those results when interpreting them.
