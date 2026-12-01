# Wasted work on the Radix experimental branch

Branch `Experiemental-Radix-SOGS` at `4129ba0`. These notes list costs that do not change the splats drawn, the order applied, or the bytes a later frame still needs. A cost that buys a result the frame uses is left out, including when that result is expensive.

No new device capture was run for this pass. Millisecond figures below are the existing standalone sort measurements and the North Graveyard readback comparison already recorded in `RADIX_EXPERIMENT.md` and `repros/radix-buffer-growth/REPORT.md`. The other items are wasted by data flow: the result is discarded, recomputed and thrown away, or never read. They are not claimed frame-time wins until a capture on the target device says so.

## 1. Sort scratch is allocated inside the sort that needs it

Sorting a stable count is cheap. Growing the scratch during that sort is not.

The standalone sorter, with no scene and no Studio, records about **73 ms** inside `WgpuSplatSorter.sort` when the working count goes from 3.6 million to 5 million, and **0.6–0.9 ms** when the same sorter sorts 5 million again. In the 73 ms callback, six `createBuffer` calls take **47.9 ms**. Four of them are 28.8 MB key/value buffers. Capacity doubles from 3,600,000 to 7,200,000 elements, so the allocation is larger than the count that triggered it.

`WgpuCompact.compact` and `WgpuRadixSort.sortIndirect` call `ensureCapacity` on that path (`src/rendering/radix/vendor/radix.module.js`). `WgpuBuffer.makeAttribute` builds each buffer from a zeroed CPU typed array, and Three uploads that array when it creates the GPU buffer. After that, the sort uses the GPU buffer. The zero-filled CPU copy is not sort input.

Streaming walks the visible count up through those doublings while the camera is moving. Each doubling repeats the hitch. A foreground and a splat background each have their own selected budget (default 4 million), and one sorter serves the combined collection, so a reserve of a single asset budget still grows later.

**Change.** Reserve compact and radix capacity up to the combined selected budget once, after the scene is ready and before interactive motion. The GPU memory of that ceiling is the budget the preset already asked for. Paying for it mid-turn is the waste. Do this in the adapter if the sorter can grow outside `sort`; otherwise a small, reviewed change in the vendored sorter, with provenance updated. Creating the GPU buffer without copying a CPU array of zeros is the upstream request already written in `repros/radix-buffer-growth/REPORT.md`.

**Leave in place.** The sort itself at a fixed capacity. `SplatRenderer.prepare` already covers the current collection; it does not cover the next doubling.

## 2. A single-row range table still binary-searches every splat

`rangesOf` in `src/rendering/radix/sog/lodStream.ts` merges touching leaf spans into a table. `rangeLookup` in `src/rendering/radix/sog/sh.ts` then runs a fixed 12-step loop (`RANGE_STEPS`) per splat, per projection, to turn a draw index into a stored index.

When the merge produces one row, that search has a closed form: stored index = row offset + draw index. The loop still runs. With one row, `n` starts at 1, the `n > 1` body never runs, and the shader still issues the loop plus a texture load of a constant. A file whose shown leaves are contiguous in splat order collapses to that one row. The row count is known when the table is built.

**Change.** If the merged table has one row, bind the object with a base offset and no range texture. Keep the search for tables with two or more rows; that search is what avoids uploading a per-splat index.

## 3. The CPU-sort session finishes an order it is about to drop

`createRadixBackend` locks the session to the WebGL2 CPU sort when the browser can start immersive VR and has no `XRGPUBinding`. On Quest that is the whole page, including the 2D view before entering XR.

`RadixBackend.update` runs `asset.update` only when `sortMode === 'gpu'` or the applied order's collection is already the current one. Until that order lands, the stream cannot remove leaves. `SplatView` runs one CPU sort at a time (`autoSorting`) and keeps the collection alive in `pending` until the order is applied. The keys are read back and the worker sorts the heavy collection; the stream may then publish a smaller one and sort again. The first order describes splats the new selection is discarding.

`defaultLodSettings(true)` asks for a 2 million splat budget on the CPU path. `RadixAsset.applySettings` overwrites `splatBudget` with the preset, whose default is 4 million, on the same load. The 2 million cap never reaches a frame. North Graveyard was measured at about 5 million shown on the GPU path; that preset on the CPU path sorts the desktop count.

The wait was added so a moving camera cannot queue detail faster than sorts finish. That bound is doing useful work. The part that does not is refusing a **smaller** selection made only of files already resident.

**Change.** Keep the wait for new uploads. Still publish a selection that only drops ranges. Reject an order whose collection is no longer the one the view draws, so the in-flight heavy sort does not have to finish before the lighter one starts. Apply the CPU budget the selector already computed, instead of the desktop preset, whenever `sortMode` resolves to `cpu`.

**Leave in place.** Worker sorting as the Quest algorithm, and the rule that new files wait for the current order.

## 4. The stream rebuilds a draw list the renderer then ignores

`SogLodStream.update` sets `changed` after every `selectLevels` call, with no comparison against the previous `desired` array. A moving view reselects at least every 100 ms, and every 6 degrees while view priority is on.

`changed` causes `priorities()`, then `show()`, then `evict()`. `show()` walks every leaf, calls `target()` (which `priorities()` already called), builds `leaves.join(",")` for every resident file, and wraps a new `SplatCollection`. That constructor maps, freezes, and redefines properties on every object. `RadixBackend.update` replaces the renderer collection only when object identity changes. When the levels are the same, the wrapper and the strings are discarded and the sort is left alone.

On a frame that does land a file, `priorities()` runs again after `show()`, so the first demand map is used for the upload and then thrown away. That second walk is required because residency changed. The walk after an **unchanged** `desired` array is not.

**Change.** Byte-compare `desired` with the previous selection. Skip `show()` when it matches. Build the object cache key from the leaf span the table already has, without allocating a comma-joined string to test equality.

## 5. Whole-file decode stores splats the range table does not draw

`uploadSogGpu` writes `meta.count` splats for the file. The draw uses the merged spans of leaves that are actually shown. Other leaves in that file stay in the GPU buffer until nothing in the file is wanted. `evict` drops whole files, not unused spans. Resident-splat stats count `file.splats`; shown stats count only the drawn ranges. The gap is decoded, resident, and undrawn.

This is waste only for that gap. A file whose shown spans cover its splats is paying for data the frame uses. Chunk size at conversion decides how large the gap can be. The loader has no path that uploads a span instead of the file.

**Change.** Upload the spans `rangesOf` would draw, or cut conversion files so a resident file matches the leaves that share its demand. Do not drop a span that is about to be drawn, and do not evict the coarse base files: those stay resident so a turn still has a picture.

## 6. Picking reads back images the loader just decoded

`prepareSogGpu` decodes channel `ImageBitmap`s. `uploadSogGpu` closes them, then the base-file callback hands the GPU arrays to `SurfaceProxy`. The proxy calls `arrays.read` on the tour device for windows of those splats and keeps at most 12,000 samples. The centers, scales, quaternions, and opacity were in the bitmaps that `closePrepared` just released. The GPU read exists to reconstruct them.

**Change.** Stride-sample those four channels from the bitmaps, in the decoder's own WebGL2 context, before they are closed. Keep the 12,000-sample cap. Stop reading the tour's splat buffers for this proxy.

## 7. Focus rank is computed for leaves the same call omits

In `selectLevels`, view priority runs `cameraPriorityDistance` for every leaf: several square roots, a ray-box test, and an exponential, per leaf. In guarded-view coverage, a later loop marks leaves outside both eyes and writes `-1`. The histogram skips those leaves. Their rank is never read.

Guarded view is the immersive automatic-detail policy. The rank is earned for leaves that stay eligible; the probes exist because a cheaper rank swapped nearby surfaces during motion.

**Change.** Run the outside test first and skip `cameraPriorityDistance` for leaves this call will omit.

## 8. Frame temporaries for values that already have a home

These do not change a picture. They allocate objects the next statement could write into fields the runtime already owns. The hitch size is not measured; it shows up as GC, if it shows up at all.

- `updateBubbleVisibility` allocates a `Vector3` per bubble per frame to compute a distance, then drops it (`src/runtime.ts`).
- `frame` allocates a camera position and quaternion every frame, and more vectors on frames that move.
- `CollisionOverview.update` clones `matrixWorld` and allocates a `Vector3` every frame while the guides are visible, then returns immediately when the chosen level did not change.

**Change.** Reuse fields. Worth doing when a capture shows allocation pauses, and not before the items above.

## Left in place

| Cost | Why it stays |
| --- | --- |
| Sort at a fixed capacity (about 1 ms at 5 million in the standalone replay) | That is the sort the frame asked for. |
| One file uploaded per frame | Bounds work. The waste is unused splats inside that file (item 5), not the one-file cap. |
| Coarse base files kept resident | A turn still has to draw something. |
| Sorted-count readback once a second | North Graveyard, 120 s, hardware WebGPU: 50.0 ms worst interval with readback, 66.7 ms with it bypassed. Not the stall. |
| Warm paged-physics steps | Isolated probe: first step about 78 ms, later steps at or below 0.6 ms. |
| `cameraPriorityDistance` for leaves that remain eligible | Simpler ranks were swapping fine and coarse surfaces. |
| Selection tint while a volume is active | The editor asked for that color. An empty volume list does not run the loop body. |
| Authored SH degree and sort-bit width | They change the picture or the order. |
| The 12-step search when the merged table has two or more rows | That search replaces a per-splat index upload. |

## Order to try

1. Reserve sort scratch to the combined selected budget outside the sort callback.
2. Skip the range search for a one-row table.
3. Let a CPU-sort session drop already-resident detail without waiting, and honor the 2 million CPU budget.
4. Upload shown spans, or cut files to those spans. Confirm the resident-versus-shown gap on a real scene before changing the converter.
5. Sample the surface proxy from the bitmaps.
6. Skip the stream rebuild when `desired` is unchanged, and skip the focus rank for omitted leaves.
7. Reuse frame temporaries if a capture shows GC.

Items 1–3 are the ones that repeat on a moving camera. Item 4 needs a measured gap before the file format changes.
