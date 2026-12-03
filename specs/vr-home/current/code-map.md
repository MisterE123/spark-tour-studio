# VR today: code map

Notes taken while reading the source at `main` 4ce1b2b (version 1.26.0),
December 3, 2026. Nothing here was run on a headset. Source lines are very
long; every reference is an identifier to search for, not a line number.

Sizes below are worked out from the constants in the code. "mrad" is the font's
em height divided by its distance: 1 mrad is 1 mm seen from 1 m. A hand-mounted
panel is taken to be 0.45 m from the eyes; that distance is a guess, the code
only keeps it at least 0.35 m away (`positionWristDock`).

## 1. Entering and leaving VR

| What | Where |
| --- | --- |
| Whether VR is offered | `useImmersiveVR` in `src/viewer.tsx`: `navigator.xr.isSessionSupported('immersive-vr')`, secure context only, re-checked on `devicechange` → `supportsVR` |
| The button | `IconButton icon="head_mounted_device" label="Enter VR"` in `.viewer-tools`, and `onXR` in `MobileTourControls`. Both are inside the `started` branch of `Viewer`: the title screen has no Enter VR |
| What "started" means | `begin()` (Enter tour, Show me around) and `visit()` (a directory result) set `started` and call `rt.load` / `rt.visit`, which load a scene. So VR is reachable only after a scene load has begun |
| Session request | `enterXR` in `src/runtime.ts`: WebGPU backend → `requiredFeatures: ['webgpu','local-floor']`, `optionalFeatures: ['hand-tracking']`; WebGL2 backend → `optionalFeatures: ['local-floor','hand-tracking']`. Reference space `local-floor` (`setReferenceSpaceType`) |
| `enterXR` and scenes | `enterXR` does not look at `this.active`. Called with no scene it would start a session showing the clear colour `#0b151d` and the `empty-grid` `GridHelper(30,30)`; `rt.project` is still null then, so the wrist menu's Scenes tab would say "No scenes available." Nothing calls it that way today |
| Errors | `reportXRSessionError` → `xrSessionIssue` → the `.status.error` alert in `viewer.tsx`, rendered only when `started && !loading` |
| Session start | first `sessionstart` listener: resets menu, `menuRecenterFrames = 2`, lowers the rig by `xrEyeHeight`, `refreshHud(true)` |
| Session end | `exitXR` (`session.end()`), called from the wrist menu's Exit VR and Home. An end the visitor did not ask for calls `onXRInterrupted` → the "Resume VR" chip (`resumeVR`), again only when `started` |
| Session and scene changes | Only `exitXR` and the two failure paths inside `enterXR` call `session.end()`. `selectScene`, `clearScene`, `unload` and `visit` do not touch the session, so one session lasts across scene changes. `AdaptiveXRRefreshController.sample` restores the frame rate when the scene context changes; it does not restart anything |
| Frame loop at the home screen | `frame()`: `if (this.homeVisible && !this.renderer.xr.isPresenting) return` — the 2D home draws nothing. In a session the loop always draws |

## 2. The 2D home screen (`src/viewer.tsx`, `!started`)

| Element | Source |
| --- | --- |
| Backdrop | `.title-backdrop`: `project.cover`, else the start scene's thumbnail (`sceneThumbnail`), else drawn orbs |
| Brand | `TourIdentity` (`branding.logo`, `branding.name`, link to `branding.website`) |
| Title, description | `project.title`, `project.description` through `LinkedDescription` |
| "Start exploring" | a `<select>` of scenes, preset to `project.startScene` |
| Enter tour | `begin()` → `rt.load(project, hosting, base, sceneId)` |
| Settings | the `viewer-settings-dialog` (Movement, Display, Audio, VR controls when `supportsVR`, Controls help) |
| "New to exploring in 3D?" / Show me around | `begin(true)`; shown until `guideStorageKey` is `done` |
| Controls help | `ControlsHelp` |
| Footer | `TourFooter`: `branding.footer`, the Studio credit unless `showStudioCredit === false` |
| Directory | `TourDirectory` (`src/tour-directory.tsx`, data from `shared/tour-directory.mjs`): heading "Choose a scene" / "Places & stories", a search box, filters All / Scenes / Views / Bubbles, results with a 52 × 38 px thumbnail, "N places · Select to go there". A result calls `visit({sceneId, kind, id})` |
| Home again | `goHome` (header Home button, wrist menu Home): `started = false`, `rt.setHomeVisible(true)`, audio suspended. The loaded scene is kept ("Keep the prepared tour for directory visits", comment on `setHomeVisible`) |

Tour-level look that exists: `project.title`, `description`, `cover`,
`appearance.glassShade` (0–1, default 0.26; `shared/appearance.mjs`), and
`branding` (`name`, `website`, `logo`, `favicon`, `tabTitle`,
`metaDescription`, `socialImage`, `publicUrl`, `footer`, `themeColor`,
`showStudioCredit`; `shared/branding.mjs`). There are no tour colours other
than `themeColor`, which only feeds `<meta name="theme-color">`.

## 3. The VR interface

Everything is drawn the same way: a 2D canvas → `THREE.CanvasTexture` →
`MeshBasicMaterial` on a `PlaneGeometry`, `depthTest:false`, ordered by
`renderOrder`, in the `overlay` scene that `withOverlay` adds to the main scene
for the one render pass. No DOM overlay, no three-mesh-ui, no WebXR quad
layers. A control is a mesh with `userData.action`; `hitUI` raycasts
`hud.children` and the dock; `highlight` tints the hit mesh; `triggerStart` /
`triggerEnd` fire the action when press and release land on the same mesh.

| Piece | Code | Size and place |
| --- | --- | --- |
| Wrist dock (always visible in a scene) | `WristShortcuts` (`src/wrist-shortcuts.ts`), `createWristDock` (`src/wrist-dock.ts`), `positionWristDock` | 602 px wide at 400 px per unit, scale 0.135 → 0.20 m wide. On the left controller when both are tracked, else 0.65 m in front and 0.2 m below the head. Modes, two "Saved views" with thumbnails and pager, a menu button |
| Wrist menu | `WristNavigation.model` (`src/wrist-navigation.ts`), `createWristPanel` (`src/wrist-panel.ts`), `showWristNavigation`, `refreshHud`, `positionHud` | Canvas 724 × 758 px at 400 px per unit. Mount `hand`: scale 0.18 → 0.33 × 0.34 m above the dock. Mount `fallback` (not both controllers tracked, so also hands): scale 0.6 → 1.09 × 1.14 m, 1.75 m ahead, 0.12 m below the head, placed once |
| Its tabs | `sections` | Scenes (gallery, 2 × 2 per page, `paginate`), Settings (`getWristSettingsPages`: Movement, Display & audio, Advanced performance), Tour help, Home (only when `onWristHome` is set) |
| Its footer | `model.footer` | "Back to content" or "About this view", "Retry scene" on failure, "Exit VR" |
| Leaving | `prompt` → `leaving` | "Return home?" — "Leave VR and open the tour home screen." / "Leave virtual reality?" — "Continue this visit in your browser." with "Stay in VR" |
| Opening the menu | `gripMenu` (`squeezestart`), `pollMenuButton` (left controller `buttons[12]`), the dock's menu button | `toggleMenu` returns at once while `this.loading` is set |
| Reader for bubble pages | `XRContent` (`src/xr-content.ts`), `xrRichContent` (`src/xr-rich-text.ts`) | Card 2.08 × 2.01 units, scale 0.167 (hand) or 0.42 (fallback, 1 m ahead). Scrolls with the right thumbstick while that ray is on the card (`updateXRContentScroll`) |
| View description | `descriptionLabel` | 1.8 × 0.4 m panel, 2 m ahead and 0.65 m down, copied to the head every frame: the one head-locked element |
| Pointer | `controllers` from `renderer.xr.getController(i)`, `rayLine`, `tip`, `controllerRay` | A line up to 3 m, a dot at the hit. Hands arrive as the same target-ray spaces; a pinch is `selectstart`. `canPointXR`: with the menu on the left hand only the right controller points, or a left tracked hand |
| Hand turning | `leftPinchTurn`, `xrPinchTurn` (`shared/xr-controls.mjs`) | pinch with the left hand away from a control and drag |
| Sticks | `xrMotion`, `stick` (`shared/xr-controls.mjs`), `turnXR` | snap 30° or smooth |
| Teleport | `updateTeleport`, `showTeleport`, `teleportRing`, `teleportLine` | Walk and Free fly only |
| Comfort | `XrComfortShield` (`src/xr-comfort-shield.ts`), `fade` (black plane 0.2 m in front, 220 ms after a jump), `headFadeOpacity` | |
| Scale | `vrWorldScale` (`scene.vrScale × view.vrScale`), `syncXRScale`, `xrUnit` | every VR size is multiplied by `xrUnit` |

Text sizes in the wrist menu (font px → em height → mrad):

| Text | px | Hand mount (0.45 m) | Fallback mount (1.75 m) |
| --- | --- | --- | --- |
| Title | 34 | 15 mm, 34 mrad | 51 mm, 29 mrad |
| Row label | 27 | 12 mm, 27 mrad | 41 mm, 23 mrad |
| Card label | 25 | 11 mm, 25 mrad | 38 mm, 21 mrad |
| Toolbar, buttons | 23–24 | 10–11 mm, 23–24 mrad | 35–36 mm, 20–21 mrad |
| Row detail | 21 | 9 mm, 21 mrad | 32 mm, 18 mrad |

A scene card in the wrist gallery is 330 px wide: 0.15 m on the hand, 0.50 m
(16°) in the fallback mount.

## 4. Loading in VR, and why the panel is left behind (#22)

State: `this.loading = {sceneId, name, cover, fallbackCover, phase, completed, total}`,
set by `setLoading`, read in 2D by `SceneLoading` (`src/scene-loading.tsx`)
and in VR by `refreshHud`. `total` is 2 to 4 steps; `phase` is text such as
"Reading scene…", "Downloading scene · 40%" (single-file scenes, in steps of
ten), "Loading splat textures…", "Preparing background…", "Opening scene…",
"Preparing first view…". It is cleared when `backend.hasPresented(mesh)` is
true for the new scene (`firstDisplay`, end of `frame`).

The VR panel (`refreshHud`, last branch): a 1.95 × 2.2 unit glass backing, the
cover image 1.65 × 0.93, a text panel with name and phase, a bar. Scale 0.6:
1.17 × 1.32 m, the name at about 25 mrad.

Where it is put (`positionHud`):

```
mount = loading ? 'loading' : both controllers ? 'hand' : 'fallback'
changed = mount !== this.hudMount
…
else {                                   // 'loading' and 'fallback'
  hud.scale = 0.6 × unit
  if (!reposition && !changed) return    // ← placed once, then never moved
  position = head + level forward × 1.75 × unit, 0.12 × unit lower; lookAt(head)
}
```

The order of calls in `selectScene(id)`:

1. `clearScene()` → `setLoading(null)` → `refreshHud()`: panel hidden, `hudMount` becomes undefined.
2. `report('Loading …')` → `refreshHud()`.
3. `progress('Reading scene…')` → `setLoading(state)` → `refreshHud()` →
   `positionHud(false)`: the mount changed to `loading`, so the panel is placed
   in front of the head **where the visitor is now**, in world coordinates
   (`hud` is a child of `overlay`, not of `rig`).
4. `this.jump(viewpoint || s.entry, false, true, true)`: the rig moves to the
   new scene's entry view and turns to its heading, in the same tick.
5. Every later `setLoading` calls `refreshHud()` → `positionHud(false)`, the
   mount is unchanged, so it returns before placing.

So the panel stays at the old scene's coordinates while the visitor is at the
new scene's entry view, which can be any distance and direction away. It can
also be left behind by the visitor's own steps or turn during a long load,
because nothing re-places it. `frame` calls `positionHud(recenter)` with
`recenter` true only once, two frames after session start
(`menuRecenterFrames`). `syncXRScale` calls `refreshHud(true)` when the VR
scale changes, which is the one case in which the panel does jump back in
front.

Other facts about loading in VR:

- While `loading` is set: the wrist dock is hidden (`positionWristDock`),
  `toggleMenu` and `openWristMenu` return, sticks and teleport are off. The
  visitor has **no control at all**, not even Exit VR, until the load ends or
  fails.
- Each `setLoading` rebuilds the whole panel (`refreshHud` releases every
  child and makes new ones), including a new `imagePanel` that shows "Loading
  image…" until the cover is fetched again.
- What is around the visitor meanwhile: the previous scene is removed at step
  1, the background is reset to `#0b151d` (`BackgroundLayer.clear`), and the
  new scene's mesh is attached before it is ready, so its first splats appear
  as they arrive, behind the panel.
- Failure: `report(text, true)` → `setLoading(null)`, `status = text`,
  `menuOpen = true`, `refreshHud(true)`: the wrist menu opens on Scenes with
  the message as a text block and "Retry scene" in the footer
  (`retryScene` → `pendingDestination`). The world is empty (`clearScene` in
  the `catch`). The message is the raw error, prefixed with the scene's name.

## 5. Backgrounds

`BackgroundSchema` (`shared/project.mjs`) already has the three kinds the
issue asks for:

| `type` | Fields | Drawn by `BackgroundLayer` (`src/background.ts`) |
| --- | --- | --- |
| `solid` | `color`, optional `topColor`, `bottomColor` | one colour as `scene.background`, or, when the two differ, a 10 m inside-out sphere that follows the camera and blends `bottom → top` over `smoothstep(-0.25, 0.25, direction.y)` (`solid`, mesh `hemisphere-background`) |
| `panorama` | `source`, `yawDegrees` | `TextureLoader` → `EquirectangularReflectionMapping` → `scene.background`, turned by `scene.backgroundRotation.y`. One image for both eyes, at infinity. No size limit and no downscaling |
| `splat` | `source`, `transform` | `backend.createAsset(url)`: a second splat asset beside the scene, any SOG kind, its own detail budget |

The Studio edits it with `BackgroundEditor` (`src/background-editor.tsx`):
"Background type" — Solid color (Top hemisphere color, Bottom hemisphere
color), Equirectangular panorama (image picker, rotation), Gaussian splat
(SOGS picker, alignment). It lives in Scene → Background. A background belongs
to a scene; there is none for the tour.

The cheapest splat the viewer shows: a single `.sog` archive
(`sogEntryType(name) === 'archive'`), the format of object bubbles
(`page.objectSog`, `objectSogReference`, `ObjectInspectionPass`). The whole
file is downloaded and decoded before anything shows; `singleSogHelp` in
`src/editor.tsx` says so and gives 2 GB as the file limit. No splat-count
limit is enforced anywhere.

## 6. Scene previews

| What | Where | Format |
| --- | --- | --- |
| View thumbnail | `viewpoint.thumbnail` | data URL in `tour.json`, JPEG/PNG/WebP, at most 300,000 characters |
| How it is made | `thumbnail()` in `src/runtime.ts`: one render of `scene` without gizmo, view geometry and collision, drawn cover-fit into a 320 × 180 canvas, `toDataURL('image/jpeg', 0.7)` | about 10–20 kB each |
| When | `jump` sets `thumbnailPending` (editing only, 1.1 s later); `frame` calls `onViewpointThumbnail(id, data)`; `src/editor.tsx` stores it if the view has none |
| Scene preview | `sceneThumbnail(scene)` (`shared/viewpoints.mjs`): `scene.thumbnail` when `thumbnailMode === 'custom'`, else the entry view's thumbnail | |
| Custom scene preview | Scene tab → "Scene thumbnail" → "Thumbnail source": Starting viewpoint screenshot / Custom image, with `ImagePicker` | a file copied to `media/<uuid>.<ext>` by `asset:image-file` (64 MB limit, `desktop/main.cjs`) |
| Tour cover | Tour settings → "Cover image" (`project.cover`) | file reference |
| Used by | title backdrop, `TourDirectory`, wrist gallery (`galleryCard`), wrist dock views, loading (`cover`, `fallbackCover`) | |

There is no way for the Studio's renderer process to write a generated image
into the project folder; generated previews are data URLs for that reason.
`asset:voxel-collision-save` is the one handler that writes generated bytes.

## 7. Performance facts

- Frame time available: 13.9 ms at 72 Hz, 11.1 ms at 90 Hz
  (`RADIX_VR_RENDERER_REVIEW.md`).
- That review's headset measurements, on one real scan at the headset's full
  eye resolution (1,680 × 1,760): 699,814 splats drew at 12.9 fresh frames a
  second, 210,101 at 21.9, 90,342 at 27.6. With the splat renderer hidden the
  same session reached 85. The first stereo draw of splats took several
  hundred milliseconds and was followed by a gap of seconds.
- Automatic detail (`shared/adaptive-detail.mjs`) and the refresh-rate
  controller (`shared/adaptive-xr-refresh.mjs`, down to 72 Hz) exist to
  recover frame rate inside scenes.
- How long a first view takes on a slow line is what
  `scripts/slow-host-check.mjs` measures (500 kB/s by default). Not run here.
