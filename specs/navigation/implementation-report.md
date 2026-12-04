# Visitor navigation implementation report

> Integration note (Claude): the eight task branches are merged on `claude/nav-integration`, with fixes on top. `after/` now holds the captures from that branch, made on Linux with software rendering. The Windows integration and GPU captures described below were never published.

The Windows clone completed the combined viewer run. Its local integration commit starts with `fefd636`. The workstation disconnected after the captures finished. This T8 checkpoint publishes the documentation, capture script and results on T4. The tested integration of T6 and T7 and its 151 capture files are still in the Windows clone.

## Branches for Claude

| Task | Review branch | Commit | Scope |
| --- | --- | --- | --- |
| T1 | `chatgpt/nav-T1` | `a2b306e` | Scene pictures |
| T2 | `chatgpt/nav-T2` | `3ebf4a5` | Scene cards, panel and sheet |
| T3 | `chatgpt/nav-T3` | `afd2c52` | Movement modes and views |
| T4 | `chatgpt/nav-T4` | `f6a8250` | More and the phone handle |
| T5 | `chatgpt/nav-T5` | `8f0fd92` | Desktop mouse look and help |
| T6 | `chatgpt/nav-T6` | `e09e6d5` | Status and retry |
| T7 | `chatgpt/nav-T7` | `18e1da8` | Guide and movement hints |
| T8 | `chatgpt/nav-T8` | Tip containing this report | Documentation and verification checkpoint |

T2 can be reviewed with T1 before the rest of the viewer. T4 integrates T2 and T3. T7 builds on T5. The Windows T8 integration includes T4, T6 and T7 and carries the selector and expectation changes needed when all controls run together. Only the task branches were published.

## Check results

Windows build 26300, Node 24.21.0, npm 11.19.0 and headless Chrome 158.0.8127.37. The automated checks used SwiftShader. Two additional desktop sessions used ANGLE Direct3D11 on the NVIDIA GeForce RTX 3090. Each task used the clone's own dependencies and built viewer. All four requested commands ran for every task.

| Task | `npx tsc --noEmit` | `npx vite build` | `node --test tests/*.test.mjs` pass / fail / skip | Mobile viewer over HTTP | Mobile viewer with Playwright file delivery |
| --- | --- | --- | --- | --- | --- |
| T1 | 0 | 0 | 707 / 68 / 7 | Failed | Passed |
| T2 | 0 | 0 | 710 / 68 / 7 | Failed | Passed |
| T3 | 0 | 0 | 724 / 68 / 7 | Failed | Passed |
| T4 | 0 | 0 | 730 / 65 / 7 | Failed | Passed |
| T5 | 0 | 0 | 723 / 69 / 7 | Failed | Passed |
| T6 | 0 | 0 | 728 / 65 / 7 | Failed | Passed |
| T7 | 0 | 0 | 728 / 65 / 7 | Failed | Passed |
| T8 | 0 | 0 | 730 / 65 / 7 | Failed | Passed |

TypeScript emitted no diagnostics. Vite produced the production bundles, with warnings about module directives. The HTTP mobile run reached Chrome, which returned `ERR_NETWORK_ACCESS_DENIED` for the clone's localhost URL. In the supplemental run, a process-local Playwright route served the same build and fixture bytes. The check script, browser DOM, WebGL renderer, input handling, assertion code and screenshot operations ran normally. This run does not verify HTTP transport.

The unchanged comparison at `c025a71` gave 724 passed, 68 failed, seven skipped. All 65 failing names in T8 also failed in that run. The failures cover local HTTP and HTTPS (`connect EACCES`), Git operations (MSYS `NtCreateDirectoryObject`), dependent publish/export assertions and a diagnostic symlink (`EPERM`). T5 additionally failed the existing voxel path timing test “a route is found near at its shortest and far at a bounded cost.” Main subsequently changed that test, and it passed in the combined run. The full suite remains red on this machine.

| Additional command under `node scripts/` | Tasks run | Outcome |
| --- | --- | --- |
| `viewer-onboarding-check.mjs` | T2, T4, T5, T7, T8 | Electron failed to install in the clone. The editor-driven run stopped at launch. |
| `tour-directory-check.mjs` | T2, T6, T8 | Same Electron launch failure. |
| `scene-navigation-check.mjs` | T3, T8 | Same Electron launch failure. |
| `smoke.mjs` | T6, T8 | Same Electron launch failure. |
| `navigation-controls-check.mjs` | T5, T8 | HTTP denied. The supplemental run timed out waiting for the legacy RAD fixture and `spark.display` readiness. The pointer and guide scenarios passed in the mobile-viewer script. |
| `walk-controls-check.mjs` | T3, T4, T8 | HTTP denied. With file delivery, the legacy RAD/Spark readiness wait timed out before the control assertions. The SOG/voxel phone movement scenario passed. |
| `slow-host-check.mjs` | T3, T4, T8 | T3 required an exported tour. T4 added a generated SOG and delayed voxel pair. Direct HTTP was denied. The supplemental T4 and T8 runs passed the desktop pending bar, prior selection and phone pending handle through completion. |
| `voxel-collision-runtime-check.mjs` | T6, T8 | The direct run failed opening the browser WebSocket (`connect EACCES`). With file delivery and a browser pipe, the integrated check reached obsolete expectations for the Free fly and Walk wording. The last observed failure expected “Navigation area: Collision data request failed” and received “Free fly isn’t available in this scene.” The complete script has no passing result. |

## Acceptance and evidence

The before and after files are captures from the built viewer and invented fixtures. The plan's unchanged welcome screen and the headset UI remain outside the implementation. The six task galleries linked below contain 104 published before and after pictures.

### T1 — scene pictures

- **Done.** `shared/viewpoints.mjs#scenePreview` preserves a custom or legacy picture. Starting-view mode tries the listed entry, then the first listed picture. Hidden views are excluded, and a scene without a usable picture returns an empty string.
- **Done.** `tests/scene-preview.test.mjs` exercises custom, legacy, entry, fallback and empty cases. T1 has no rendered surface. T2 supplies the first screenshots.
- The plan says “An unlisted view's picture is never used.” The existing helper can select an unlisted entry. The new helper filters the eligible views without changing legacy call sites.

### T2 — scene cards

- **Done.** `src/scene-picker.tsx` and `src/scene-picker.css` implement the opener, panel, modal sheet, filter and cards. `src/viewer.tsx`, the compact controls and their styles replace the in-tour selects. The onboarding and mobile scripts use the opener and cards.
- **Done.** The 3-scene desktop case checks 200 px cards, a 648 px panel, 8 px offset, the current outline, “You are here”, focus and `aria-current`. Two scenes use 438 px. One scene has no opener. The 24- and 40-scene cases cover filtering, “4 of 24” and the empty result.
- **Done.** Select current or another scene, keyboard navigation, Escape, ?, opener and outside dismissal, and focus return are exercised by the scene-card checks. The failure/loading capture changes scenes through the same card UI.
- **Done.** Two columns in phone portrait, three in landscape, modal Tab containment and fallback cards are covered by the browser checks and [T2 pictures](https://github.com/MisterE123/spark-tour-studio/tree/chatgpt/nav-T2/evidence-nav-T2). The integrated captures in the Windows clone include shade 0, 0.26, 0.7 and emulated reduced transparency on desktop and portrait.
- **Partial.** The mobile script passed with file delivery. The onboarding script could not launch Electron.

### T3 — movement and views

- **Done.** `src/navigation-dock.tsx` and its stylesheet implement the mode group, view stepper, reel and waiting bar. Viewer and compact components use the dock and remove the repeated controls from Settings. Updated selectors in the mobile, scene-navigation and walk-controls scripts.
- **Done.** The 1280 px case checks three modes, nine view cards, next/previous, wrapping, the current card and scrolling. Choosing a view in Walk preserves Walk. Breakpoint checks cover 959 px and 779 px.
- **Done.** Portrait checks measure the Walk row, pad and Jump/Crouch controls. A Free fly-only scene has a label without views. A Viewpoints-only scene retains its views. Settings has no repeated movement-mode buttons.
- **Done.** The held collider keeps the previous mode selected, exposes pending progress and enters the requested mode on completion. Reduced motion removes the pulse. See [T3 before and after](https://github.com/MisterE123/spark-tour-studio/tree/chatgpt/nav-T3/evidence-nav-T3) and the delayed-collision browser check.
- The old slow-host check required `SPARK_TOUR_ROOT`. T4 added the synthetic path so this acceptance can run in the clone without an exported tour.

### T4 — phone controls

- **Done.** `MobileTourControls`, `NavigationDock`, `TouchPad` and the viewer's `rowDown` state implement the scene/More row, handle and scene-arrival reset. The mobile, onboarding and slow-host scripts exercise the replacements.
- **Done.** The scene pill and More open separate sheets. More shows Home when available, Help, Settings and supported Enter VR. The guide keeps both rows visible and targets the scene pill at “Find your next stop.”
- **Done.** At 390 × 844 and 844 × 390 the handle starts expanded. Canvas touch collapses the row within 400 ms, sets the navigation inert, hides the caption and leaves the handle inside the safe area. Tapping it reopens the row with its box within 0.5 px of the prior position.
- **Done.** A real browser touch drag lowers the row without moving the pads or fading the top row. The keyboard path covers Enter, Shift+Tab and a subsequent pointer event. A new scene restores the row. A delayed Free fly request sets the collapsed handle busy and completes with the row down.
- **Done.** Checks cover zero transition duration with reduced motion, a 690 px mouse layout, no desktop handle at 1280 px, the 375 px arrow cutoff and simulated 47/34/21 px safe areas. See [T4 before and after](https://github.com/MisterE123/spark-tour-studio/tree/chatgpt/nav-T4/evidence-nav-T4). Hardware safe areas and thumb use remain open.

### T5 — desktop pointer controls

- **Done.** `NavigationCoach` in `src/viewer-guide.tsx`, the viewer tools and `src/style.css` provide the help button, help card, explicit Mouse look and capture note. The mobile, onboarding and navigation-controls scripts target the current UI.
- **Done.** At 1280 × 800 Viewpoints shows a 34 px help button. Walk adds Mouse look. Home and Settings occupy the upper tools, with VR conditional on support.
- **Done.** Help opens above the group, Escape closes it and returns focus. The captured note clears the dock at 1024, 1199 and 1280 px. “Try mouse look” in the guide engages practice. Verified through browser pointer lock and bounds. See [T5 before and after](https://github.com/MisterE123/spark-tour-studio/tree/chatgpt/nav-T5/evidence-nav-T5).
- The plan introduction says “T5 drops the ?”. The task's acceptance and owner review keep ? and remove the dismiss control. The implementation follows the owner review.

### T6 — refusal and retry

- **Done.** `TourRuntime.report`, `setMode`, scene selection and optional status metadata distinguish navigation refusals and scene failures. The viewer status and stylesheet show warnings, the waiting clock and scene-only retry. Updated mobile, voxel-collision, smoke and directory checks.
- **Done.** A configured collider returning 404 exercises the refused Walk button. Viewpoints stays chosen, the warning appears, and six seconds or the next mode change clears it. A missing scene shows “Couldn't open …”, logs the cause, and Try again successfully reloads it after the fixture is repaired. See [T6 before and after](https://github.com/MisterE123/spark-tour-studio/tree/chatgpt/nav-T6/evidence-nav-T6).
- **Partial.** Source inspection confirms the editor-mode branch preserves “Walk needs collision, and this scene has none.” and the informational bubble status has no action. A separate runtime probe was started. Its result was unavailable before disconnection. No Studio Preview session was verified.
- The schema removes Walk when a scene has no configured collider. The missing configured pair exposes the actual visitor refusal through the UI. The existing author-only reason for no collider is retained.

### T7 — guide and hints

- **Done.** `shared/onboarding.mjs#guideSteps` updates steps 2, 3, 5 and 7. `src/ui.tsx` shares mode hints between `ControlHints` and `ControlsHelp`. `tests/onboarding.test.mjs` checks the seven steps, all six mode/input combinations, desktop “top left”, phone “More”, and absence of the old terms.
- **Done.** [T7 pictures](https://github.com/MisterE123/spark-tour-studio/tree/chatgpt/nav-T7/evidence-nav-T7) show the four affected steps at all three sizes and the desktop hints. On the standalone T7 branch the words describe the T4 phone layout. T8 brings them together.

### T8 — documentation and hardware

- **Done.** Updated the visitor paragraph in the root README, phone and desktop procedures in `MANUAL_TESTS.md`, one unversioned release-note entry, and the verification record in design section 13.
- **Done.** `specs/navigation/current/capture.mjs` drives the viewer with generated scene, image and collision data. The 109 local after-captures cover 1280 × 800, 820 × 640, 390 × 844, 320 × 568 and 844 × 390. They include a held pad, pending handle, failure and retry, pointer lock, reduced transparency and a simulated return from VR. The synthetic scan and thumbnails are for verifying controls.
- **Done on Windows.** The viewer's WebGL context identified an NVIDIA GeForce RTX 3090 through ANGLE Direct3D11 at both requested sizes. The capture run printed “Captured 23 states at 1280 × 800” and “Captured 19 states at 1920 × 1080”.
- **Open.** The 109 software-rendered and 42 GPU captures finished before the workstation disconnected. The final gallery and the tested integration have not been published. No physical iPhone, Android phone, VoiceOver, TalkBack or headset was exercised. Physical browser toolbars, notch interaction, zoom, thumb reach, visitor use and assistive announcements remain unverified.
