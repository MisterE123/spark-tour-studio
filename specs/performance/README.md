# 3DGS Perspectives Studio performance preset format — version 1

A portable preset is a UTF-8 JSON file, conventionally `name.performance.json`:

```json
{"format":"spark-tour-performance-preset","version":1,"name":"My headset","settings":{"pixelRatio":1,"lodSplatScale":0.5,"maxSh":1}}
```

`preset.schema.json` is the JSON Schema (2020-12); `balanced.performance.json` is a complete example. The editor imports through the same runtime validator. Unsupported versions, unknown fields, wrong types, out-of-range values, blank names, and central angles larger than outer angles are rejected. Omitted settings use the defaults below. Names are trimmed, 1–80 characters. Presets contain settings only, never scripts or asset paths. Import is limited to 64 KiB.

| Setting | Range | Default | Meaning |
| --- | --- | --- | --- |
| adaptiveDetail | boolean | false | Temporary automatic detail reduction when visible frames stay slow. A tour made with **New project** from 1.27.0 has it on in each built-in preset; a preset file or an older tour that leaves it out has it off. |
| adaptiveTargetFps | 30–60 | 60 | Desktop frame-rate goal; XR uses the session refresh rate or 72 FPS if unavailable. |
| pagedExtSplats | boolean | false | Use extended precision for the shared foreground/background streaming pool. 32 bytes per base splat instead of 16. |
| pixelRatio | 0.5–2 | 1.5 | Desktop pixel-density cap, additionally capped by device pixel ratio. Does not resize the XR framebuffer. |
| lodSplatCount | integer 0–8,000,000 | 0 | Base visible-splat target; 0 uses Spark's device defaults. |
| lodSplatScale | 0.25–2 | 1 | Multiplier on the base target. |
| lodRenderScale | 1–5 | 1 | Minimum LoD pixel size; higher reduces tiny detail. |
| maxSh | integer 0–3 | 3 | Maximum rendered spherical-harmonic color degree. Does not change the asset. |
| minSortIntervalMs | 0–200 | 0 | Minimum sorting interval in milliseconds. |
| sortRadial | boolean | true | Radial sorting; false uses depth sorting. |
| minPixelRadius | 0–3 | 0 | Cull tiny projected splats. |
| maxPixelRadius | 64–1024 | 512 | Limit large projected splats. |
| maxStdDev | 2–3 | sqrt(8) | Gaussian extent; lower reduces overdraw. |
| minAlpha | 0–0.1 | 0.5/255 | Opacity cutoff. |
| coneFov0 | 0–180 | 90 | Full-detail cone angle in degrees. |
| coneFov | 0–180 | 120 | Outer cone angle; must be >= coneFov0. Set both to 0 to disable angular foveation. |
| coneFoveate | 0.1–1 | 0.4 | Peripheral LoD detail fraction. |
| behindFoveate | 0.05–1 | 0.2 | Behind-view LoD detail fraction. |
| xrFoveation | 0–1 | 1 | XR compositor foveation; browser/headset may ignore this hint. |

Numeric settings apply live. Changing `pagedExtSplats` recreates Spark's streaming pool and reloads the current scene and its background, preserving the camera position, movement mode, and active WebXR session. The WebGL renderer and canvas are retained. The application keeps an 8,388,608-splat paging pool; extended precision uses more memory and bandwidth. Sort throttling and culling can introduce visible artifacts. Splat targets are not hard GPU-memory limits. SH rendering limits do not promise reduced streamed file size. FPS is observed frame cadence, not GPU timing; compare presets on the actual capture/device.

## Automatic detail adjustment

Automatic adjustment is off unless explicitly enabled in the editor or visitor settings. It temporarily scales the authored `lodSplatScale` between 25% and 100%, leaving the saved preset, source assets, SH degree, precision, render resolution, physics and XR session unchanged. The performance readout shows the current percentage. Disabling it or applying a preset restores the authored target immediately. This is a visible-splat target adjustment, not a memory-pool limit or a promise of reaching the requested frame rate.

Both adaptive fields are optional. When absent, the runtime uses off and 60 FPS without writing those defaults into project or preset JSON. Merely opening and saving a legacy project therefore preserves the older strict preset format. Enabling the option adds explicit metadata that requires a build supporting automatic detail; earlier releases reject those new fields. Turning it off in the controls removes both fields from the current settings. Update or remove any other saved presets that still contain adaptive metadata before reopening the project in an earlier release. The same compatibility condition applies to exported preset files and tour configuration.

Sampling begins only with a ready, visible scene containing rendered splats, after four seconds of settling. Loading covers, empty frames, hidden tabs, editor geometry work, transitions, content panels and XR focus loss do not count. Initial network waiting alone cannot lower detail. Continuous streaming does not disable adaptation: sustained slow frame cadence while detail arrives can still reduce work. This measures the overall viewing cadence rather than separating GPU, decoding and CPU costs.

In a browser window, sustained frame times more than 20% above the target frame interval trigger a trial budget reduction of up to 25%. The Radix viewer measures the benefit before retaining a reduction. Six seconds of healthy cadence allows a ten-percentage-point recovery up to the authored budget. A scene or viewpoint change starts a new observation. Desktop targets range from 30 to 60 FPS. Immersive VR follows the headset's refresh rate and uses its own response thresholds. Test the result on the target device.

ExtSplats stores source coordinates as float32 rather than the compact pool's float16, reducing additional coordinate quantization while decoding RAD files. It cannot restore precision already lost when the source RAD was created. Spark's intermediate accumulator remains camera-relative and uses its normal compact encoding. See [Spark's precision and streaming documentation](https://sparkjs.dev/docs/lod-getting-started/#handling-huge-coordinates) and [ExtSplats encoding](https://sparkjs.dev/docs/ext-splats/).

## Tour storage and precedence

`config/tour.json` optionally contains `performance: {defaultPresetId, defaultSettings?, presets: [{id, name, settings}]}`. IDs are stable alphanumeric/underscore/hyphen strings and must be unique. There must be 1–100 presets and the default must exist. `defaultSettings`, when present, is a complete settings object validated with the same rules as preset settings. It overrides the selected preset for the tour without modifying that named snapshot. Old tours omit it and continue using the selected preset. Tours without `performance` get Balanced, Lightweight and High detail defaults. Project Save, Save As, recovery autosave, undo/redo and export preserve the library and custom adjustments.

The resolved tour settings apply when the editor opens a project or the viewer loads a tour. Visitors may select any saved preset or make temporary advanced adjustments; these survive scene changes but do not rewrite the tour. Editor tuning controls immediately update `defaultSettings`; normal project Save writes them to disk. Selecting a named preset sets `defaultPresetId` and clears `defaultSettings`. Save preset updates the selected named snapshot; Save as new preset creates and selects a new snapshot. Both clear `defaultSettings` because the selected preset now contains the current settings. Export preset writes the current settings as a reusable file.

Exports include individual `performance/<id>.performance.json` files, the resolved tour settings at `performance/active/preset.performance.json`, and this specification. The active copy uses a subdirectory so it cannot conflict with any named preset ID. These files are portable exchange copies, not a second source of configuration: edit `config/tour.json` or import a preset and re-export to change tour defaults. Importing creates and selects a new ID. Deleting the selected preset clears custom adjustments and selects the first remaining preset; deleting the last preset is disabled.

The stable runtime integration uses Spark 2.4.0. The schema version tracks the preset contract, independently of the application or renderer release. Invalid data is reported rather than silently ignored.

## Experimental Radix settings

The `Experiemental-Radix-SOGS` branch preserves the fields above and adds an optional `settings.radix` object. The experiment applies the shared `pixelRatio`, `maxSh`, `minPixelRadius`, `maxPixelRadius`, `maxStdDev`, `minAlpha`, `xrFoveation` and automatic-adjustment fields. Spark-specific tuning remains stored, but is not reinterpreted as Radix tuning. A project without the namespace uses Radix defaults in memory; merely opening and saving it does not add those defaults. Older stable versions that do not know the namespace reject presets containing it.

`radix.schema.json` describes this block; `radix-balanced.performance.json` is a complete exchange example. Angles are degrees. Distances use the normalized scene's meters; the backend converts distance thresholds into each asset's local units. Named presets, custom tour adjustments, Save, recovery, Undo and portable export all use the existing preset library and exchange format.

| Radix setting | Default | Meaning |
| --- | --- | --- |
| method | ewa | Projection method: ewa, 3dgut, htgs or raygs. |
| sortBits | 24 | Sort key precision: 16, 24 or 32 bits. |
| sortMode | auto | Automatic uses GPU sorting on WebGPU and worker sorting on WebGL2. Choose `xr-worker` for background sorting in immersive VR and automatic sorting in the browser. In this mode VR uses an all-direction order with an effective `sortGuard` of 0. Explicit `cpu` and `gpu` remain available. |
| autoSortDistance / autoSortAngle | 0.05 / 5 | CPU sort movement and turning thresholds. GPU sorting runs each frame. |
| selectedSplatBudget | 4,000,000 | Selected splats per asset, independent of saved Spark detail targets. A foreground and a splat background each receive this budget. |
| residentSplatBudget | 16,000,000 | Retained splat-data target per asset; must be at least the selected budget. Required coarse coverage, textures and pending work also consume memory. |
| lodBudgetMode | limit | limit uses distance thresholds and a budget cap; target raises detail toward the cap. |
| lodSelection | omitted (Automatic) | `view` prioritizes the camera view and `distance` prioritizes proximity. Automatic uses camera view with automatic detail enabled and distance with a fixed budget. In VR, camera view follows the headset. |
| lodBaseDistance / lodMultiplier | 5 / 3 | Detail transition distance and the factor between successive levels (multiplier range 1.2–10). |
| lodRangeMin / lodRangeMax | 0 / 7 | Finest/coarsest allowed levels, clamped to the source's available levels. The minimum cannot exceed the maximum. |
| lodBehindPenalty | 2 | Increased effective distance behind the camera. |
| lodUnderfill | 5 | Coarser resident levels usable while selected data loads. |
| lodUpdateDistance / lodUpdateAngle | 0.5 / 90 | Camera movement/turn needed to reconsider selected levels. |
| minContribution | 0 | EWA projected opacity-area culling threshold; 0 disables it. |
| blurAmount / preBlurAmount | 0.3 / 0 | Accepted for older presets and ignored. Each scene is drawn with the screen-space filter it was trained with: 0.3 px² for ordinary scenes, 0.1 px² with opacity compensation for scenes whose SOG says `"model": "antialiased"` ([SOG format](../sog-format.md#what-model-asks-of-a-renderer)). |
| sortGuard | 0 | CPU sort view margin; 0 keeps all splats in its sort. |
| xrResolutionScale | 1 | Eye-buffer resolution factor, applied at the next XR session start. |

In an ordinary browser window, automatic detail requests between 25% and 100% of each asset's selected budget. It tries a reduction after sustained slow frames, lets the new selection settle for four seconds, then observes two seconds of frame times. It keeps the reduction if the mean improves by at least 10% and at least 2 ms. Otherwise it restores the previous budget and can retry when the workload changes. Immersive VR uses headset-specific entry and feedback settings.

Camera view priority works with either a fixed or an automatic budget. When all eligible levels fit, the viewer keeps them. Under pressure it spends refinements preferentially in front of the camera, including regions that overlap the center of the image. Directional detail updates follow turns of six degrees or the authored update angle if smaller. A behind-view distance factor of 1 gives all directions equal weight when ranking upgrades. Upgrades respect the preset ceiling and authored distance and level limits.

In a browser window the selector keeps coarse coverage around the viewer. A reduced automatic budget can allow extra room above coarse coverage, up to 10% of the smaller of the reduced request and the coarse count.

In VR, the initial automatic budget is capped at 750,000 splats per asset. With camera view priority, both tracked eye projections define the region to cover, with a margin for head motion and roll. On the first stereo selection, coarse ranges outside that region are discounted. Until the headset supplies frame timings, the request is also capped at twice the visible coarse count, with a minimum ceiling of 50,000 for small scenes. The authored budget still applies. Healthy frame timing can subsequently increase detail beyond this opening limit. The selector omits those ranges even when there is budget to spare. Their coarse files stay resident for turns and teleports. As frame timing changes, the minimum request follows the coarse cost of the protected region. A region visible to either eye keeps coverage. Fixed budgets, Distance priority and a behind-view distance factor of 1 retain whole-scene coarse coverage. Required coverage can exceed the requested budget.

Once tracked frame timing is available, automatic native WebGPU stereo can retain an allowance for finer detail near the direction of the head. The allowance is capped at twice the guarded coarse count or 150,000 additional splats, whichever is smaller, and stays within both the authored budget and the 750,000 opening ceiling. Normal adaptive recovery can subsequently exceed that ceiling. Sustained severe stalls can release the allowance. A period of improved timing allows gradual recovery. This uses the headset orientation and does not require eye tracking or a change in eye resolution.

The readout totals visible draw/sort splats, supplied fallback splats, selected detail and resident splats across the active foreground and background, and reports the actual WebGPU/WebGL2 backend. These counts describe splats. Memory use, transfer time and frame rate require separate measurements.

### Per-scene detail policies

Scene properties expose **Scene detail & distances**. Each control starts at the tour's current default; checking its override stores only that field. An aerial scene can retain detail farther away while a room keeps the tour's shorter distances. **Use tour defaults for this scene** removes the scene policy entirely. Existing projects stay unchanged until an override is authored.

The scene object optionally stores `performance: {radix: {...}}`, validated by `scene.schema.json`. For example:

```json
{"performance":{"radix":{"lodBaseDistance":150,"lodMultiplier":2.5,"lodUpdateDistance":3}}}
```

Allowed overrides are `lodBaseDistance`, `lodMultiplier`, `lodRangeMin`, `lodRangeMax`, `lodBehindPenalty`, `lodUnderfill`, `lodBudgetMode`, `lodSelection`, `lodUpdateDistance`, `lodUpdateAngle`, `autoSortDistance` and `autoSortAngle`, with the same ranges and units as the corresponding tour settings. Omitted fields inherit. Device budgets, resolution, projection, sort backend, precision, color detail and XR settings remain tour or visitor controls. If a scene supplies only one allowed-level endpoint and a later tour preset puts the inherited opposite endpoint outside that range, the inherited endpoint is clamped to the authored endpoint. An explicitly authored reversed pair is rejected.

Resolution order is tour defaults (selected preset or custom tour adjustments), then temporary visitor settings, then the current scene's authored policies. Applying a visitor preset preserves scene overrides. Scene changes resolve from the visitor's baseline again; a scene's distances do not leak into another scene. Visitor controls show the effective values and identify controls authored for the current scene. All device controls remain adjustable. Scene policies survive Save, Save As, recovery, Undo, duplication, source replacement and export as part of normal project data; reusable named preset files continue describing tour/device settings independently of any particular scene.

### Per-viewpoint detail policies

The View inspector also exposes **Viewpoint detail & distances**, inheriting the scene's effective defaults. Check only the controls the selected view needs to change, or choose **Use scene defaults for this viewpoint** to remove its policy. The viewpoint optionally stores the same sparse `performance: {radix: {...}}` structure, described by `viewpoint.schema.json`. It supports the same distance/detail policy fields and validation as scene overrides, with no copied defaults or per-view device budgets.

Final precedence is tour defaults, temporary visitor adjustments, scene overrides, then the active viewpoint's overrides. An unlisted viewpoint retains its settings in the editor. Visitors arriving at that position use the scene policy. Selecting another viewpoint or leaving the authored view resolves from the scene again. The previous view's values never become the next view's defaults. A one-sided viewpoint level endpoint constrains the inherited scene endpoint without changing the saved scene. All project persistence/export operations carry this optional viewpoint data unchanged.

### Editor frame history

The Scene inspector's collapsible **Frame performance** panel tracks raw rendered-frame intervals for the current scene in a bounded 60-second history. It displays current and average FPS, the slowest frame, and a count of frames lasting at least 50 ms. Graph buckets retain their slowest sample so a single stutter stays visible. **Reset** starts a fresh capture. Changing scenes or entering/leaving XR starts a separate capture rather than mixing refresh rates. Loading covers, hidden browser tabs and suspended XR intervals break continuity and do not become false stalls. Visible streaming and navigation preparation remain measured. The graph is editor UI only and never appears over the tour or on its landing screen. Frame cadence includes CPU work, GPU waiting and scheduling; it is not a GPU-only timer or a guarantee of smoothness on another device.
