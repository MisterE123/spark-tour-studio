# Where the old collision system is wired in

A map made on December 2, 2026 from branch `claude/voxel` before the rewrite.
Identifiers are in `src/runtime.ts` (class `TourRuntime`) unless a file is
named. Lines in this repo are very long, so search by identifier.

Mode ids: `'jumps'` (Viewpoints), `'explore'` (Walk), `'fly'` (Free fly).
`TourRuntime.jump(id)` means "go to a viewpoint". The jump action is
`requestJump`.

## Runtime state

- Physics: `collider` (THREE.Group), `world`, `body`, `character`, `capsule`
  (Rapier).
- Paged loading: `pagedCollider`, `colliderAbort`, `colliderGeneration`,
  `colliderSource`, `colliderLoading`, `colliderFailure`,
  `initialColliderLoad`, `colliderTransition`, `transformKey`,
  `colliderTransformKey`, `fallbackNavigationDirty`, `pagedNavigationAligned`.
- Walking: `walking` (WalkingMotor), `walkMotion`, `walkCamera`, `routes`
  (WalkingRoutes).
- `collisionMovementBlocked`: true while a declared collider is still loading.
  Gates `capturePointer`, `jump`, `updateTeleport`, `triggerStart`,
  `visitBubble` and frame-loop movement.

## Loading

- `selectScene` → `loadInitialCollider` → `loadColliderLoop` → `loadCollider`
  when `editing || mode!=='jumps'`. A Viewpoints-only visitor loads nothing
  until `setMode` → `prepareColliderMode`.
- `loadCollider` calls `loadPhysics()` and `colliderUrl(s,hosting,base)`, then
  takes the paged path (`isPagedCollision`, `PagedCollider`,
  `createCharacter`, `configurePagedNavigation`) or the GLB path
  (`rebuildPhysics`, `routes.build`).
- Teardown: `clearScene` → `clearCollider` → `clearPhysics`. `dispose`.
- Editor: `updateScene(scene)` reapplies transforms and calls
  `rebuildPhysics`; a changed `scene.collider` calls `replaceCollider`;
  `activateCollider(scene)` is awaited after generation; `showCollider(bool)`.
- Per frame: `syncCollisionActivity`, `pagedCollider.update`.

## Queries the runtime makes

- `allowedPosition`, `allowedWalkingPosition` (capsule .6/.24 plus a head ball
  of .095 on desktop), `validWalkingPlacement` → `clearXRFeetPosition`,
  `allowedWalkingHeadMotion`, `focusCollision`, `paged.prepare` leases.
- About 25 direct Rapier call sites outside `PagedCollider`: `RAPIER.Ball`,
  `Capsule`, `Ray`, `castShape`, `intersectionWithShape` in head fade, walk
  camera, crouch, teleport and XR feet checks.

## Desktop walk

- Input: `keyboardMotion(keys,mode)`, `isJumpKey` → `requestJump`, touch via
  `setTouch`/`setTouchLift`/`setTouchCrouch` (`src/ui.tsx`), pointer lock
  `lookRotation`.
- Motion: levelled move vector × `speed*dt` (× .55 crouched). `speed` =
  `movementSpeed(project,active,speedMultiplier)` = base 2 m/s × scene
  `speedMultiplier` × visitor speed. `walkMotion.step` adds acceleration, then
  `walking.step(world,character,capsule,body,{x,z,dt,jump,stepHeight,allows})`.
- Eye: `walkCamera.update(target=body.y+viewHeight-.87)` smooths steps.
  `viewHeight` from `setViewHeight` (1–2.4, `walkingSettings().height`).
  Crouch (`updateCrouch`) lowers the eye by .6 and halves the capsule.
- Step height: `setStepHeight` → `normalizeStepHeight` (0–1, default .5334).
- Jump 4.8 m/s, gravity 9.81, fall cap 15 m/s. A fall below y < -200 resets
  Walk.

## Spawn

- `setMode('explore')` uses `nearbyWalkingFeet(...)` around the head or the
  `walkStart` viewpoint (`content.localToWorld(start.position)`), then
  `placeFeet()`.
- `selectScene` calls `jump(viewpoint||s.entry)` then `setMode(mode,true,...)`
  and falls back to `'jumps'` when navigation fails.

## Click to walk

- `click()` → `walkTo(origin,ray)` → `paged.raycast` → `clickedWalkingFeet` →
  `routes.find(start,feet)`. `src/walking-routes.ts` runs
  `navigation.worker.ts` (Recast). `routes.direction(bodyPos)` steers each
  frame; `followView` turns the desktop rig; `routeStall>2s` cancels. The
  route is drawn as ribbon `routes.line`. `viewer.tsx` shows "Stop walking".
  `src/navigation-cache.ts` is an IndexedDB route cache.

## Free fly

- `setMode('fly')`: `nearbyFlyPosition(...)` or the error "Choose a view
  inside the navigable area before entering Free fly".
- Frame: `flyMovement(world,eye,move,capsule,flyRadius)` in
  `shared/flying.mjs`. `flyRadius` .2 on desktop, max(.2, head radius + .015)
  in XR. Desktop flight follows pitch; VR flight is levelled.

## VR

- Sticks: `xrMotion(...)` (`shared/xr-controls.mjs`) feeds the same move
  vector. `rig.y` follows `body.y`.
- Snap turn `turnXR(±π/6)`; independent of collision.
- Head safety: `headFadeOpacity(head)` fades when the head ball
  (`xrHeadRadius=.1*xrUnit`) penetrates; `lastSafeHead`.
- Teleport: `triggerStart` → `teleportController`; `updateTeleport` per frame;
  `triggerEnd` → `placeFeet(teleportPoint)` with a 220 ms fade. The pointer is
  a straight ray (`controllerRay`, far 30), needs `direction.y<=-.06`, range
  25 m. Walk uses `updatePagedTeleport` (async raycast, leases,
  `teleportWalkingFeet`, `validTeleportLanding`, state machine `teleportAim`
  `pending|ready|invalid`). Fly ray-casts the splat (`this.mesh`) and checks
  the landing with `updateDroneTeleport`/`clearXRFeetPosition`. Visual:
  `teleportRing`, green ready, grey pending, red invalid.

## Spaces

- The THREE scene root is the physics space. `content` carries
  `scene.transform`. Viewpoints, hotspots and `collisionAuthoring` volumes are
  scene-local (children of `content`).
- `vrScale` = `vrWorldScale(scene,view)`; `syncXRScale` scales the rig;
  `xrUnit=rig.scale.x` scales head radius, eye height (1.7×) and the ring.
  The walking capsule and step height are fixed world metres.

## Other consumers

- `visitBubble`: tries six spots 2.5 m around a bubble with
  `nearbyWalkingFeet`/`nearbyFlyPosition` and `checkBubbleOcclusion`.
- Bubble occlusion: `bubbleOcclusionWorld`, `updateBubbleOcclusion`,
  `occlusionRayBlocked` use Rapier `castRay`.
- `?diagnostics` sets `window.tourRuntime`. About 36 scripts read collision
  internals through it.
- Area preview stays: `CollisionSelectionLayer` (`src/collision-selection.ts`)
  and `mesh.setSelection(volumes)`.

## Editor

- `src/editor.tsx`: `collisionJob`, `complete` sets `target.collider`,
  `colliderTransform=emptyTransform()`, `rt.showCollider(true)`,
  `rt.activateCollider`. Inspector tab `'collision'` ("Mesh"): collision asset
  input, import/relink, "Collider alignment", wireframe toggle,
  `<CollisionEditor>`. Hosting field `collisionBaseUrl`.
- `src/collision-job.ts`, `src/collision-builder.ts`,
  `src/paged-collision-builder.ts`, workers `collision-worker.ts` (Pyodide),
  `paged-collision-worker.ts`, `paged-physics.worker.ts`,
  `navigation.worker.ts`. `src/splat-leaves.ts` reads SOG leaves.
- Bridge (`src/model.ts` `EditorBridge`, `desktop/preload.cjs`,
  `desktop/main.cjs` lines 143–153): `saveCollisionGlb`,
  `begin/appendCollisionDiagnostics`, `beginPagedCollision`,
  `appendPagedCollision`, `pagedCollisionKeys`, `readPagedCollision`,
  `writePagedCollisionTile`, `finalizePagedCollision`, `abortPagedCollision`.
  Main-process state `collisionWriter`, `collisionLogs`; busy allow-list at
  line 39.
- Disk: `colliders/<uuid>.collision.glb` or
  `colliders/<id>/scene.collision.json` + `tiles/`. Ignore patterns in
  `desktop/git.cjs`, `site-publish.cjs`, `tour-files.cjs`.
- Export and validation: `desktop/export.cjs` `materialize(colliderRef,
  'collision')`; `desktop/tour-files.cjs` `collectTourFiles`;
  `shared/project.mjs` `allReferences`, and `validateProject` requires the
  collider to match `/\.(glb|collision\.json)/` and "Walk needs a collider and
  walking start".

## Schema

- Scene: `collider`, `colliderTransform`, `collisionAuthoring`
  (`shared/collision-selection.mjs`), `walkHeight`, `walkStepHeight`,
  `speedMultiplier`, `vrScale`, `modes`, `entry`, `walkStart`.
- Project `navigation` (`shared/navigation-settings.mjs`): `baseSpeed`,
  `walkHeight`, `walkStepHeight`; defaults 1.7 and .5334.
- Hosting `collisionBaseUrl`. Bubble setting `occlusion`.

## Dependencies

- `@dimforge/rapier3d-compat`: `shared/physics.mjs`, `physics-loader.mjs`,
  `src/physics-loader.ts`, `src/runtime.ts`, `src/paged-collider.ts`,
  `src/navigation.worker.ts`.
- `recast-navigation`: `shared/navigation.mjs`, `shared/paged-navigation.mjs`,
  `desktop/paged-collision*.cjs`.
- `pyodide`: `scripts/bundle-meshing.mjs` → `dist/editor-engine`; npm script
  `bundle:meshing` is chained into `build`.
- Licences: `scripts/licenses.mjs` line 19, `THIRD_PARTY.md`.

## Checks

- CI (`.github/actions/radix-windows/action.yml`): unit tests via `npm test`;
  scripts `radix-walking-detail-check`, `radix-collision-check`,
  `collision-preview-lifecycle-check`, `collision-engine-check`,
  `paged-collision-engine-check`, `navigation-cache-check`,
  `xr-drone-teleport-check`, `xr-wrist-menu-check` (bundles recast),
  `radix-xr-check` (copies rapier and recast wasm), `scene-performance-check`
  and `radix-adaptive-check` (esbuild plugin for the rapier `?url` import),
  `mobile-viewer-check`, `studio-build-check`.
- Unit tests tied to the old system: `air-*`, `collision-builder`,
  `collision-cancel`, `collision-ray`, `collision-stream`, `collision-sweep`,
  `collision-physics`, `collision-diagnostics`, `collision-job`,
  `collision-overview`, `collision-vertices`, `paged-*`, `narrow-walk`,
  `navigation` (also holds Quest stick-axis tests to keep),
  `navigation-step-height`, `walking-step`, `walking-motor`, `teleport`,
  `physics`, `physics-loader`, `walking-routes-refresh`,
  `radix-bubble-occlusion` and `radix-presentation-picking` (both bundle
  `runtime.ts`), `sharing` (collision byte ranges).
- Keep: `collision-selection`, `navigation-input`, `walk-camera`,
  `authoring-movement`, `navigation-defaults`, `walking-settings`.

## Wording and documents to rewrite

`shared/onboarding.mjs` 533–537, `src/ui.tsx` `ControlHint`, `viewer.tsx`
teleport help, `wrist-navigation.ts` 307–308, `editor-help.tsx`,
`navigation-settings.tsx`, `src/git-panel.tsx`; `README.md`,
`NAVIGATION_SETTINGS.md`, `HOSTING.md`, `MANUAL_TESTS.md`,
`COLLISION_RESEARCH.md`, `THIRD_PARTY.md`.

## Pure modules to keep

`walk-motion.mjs`, `walk-camera.mjs`, `navigation-input.mjs`,
`xr-controls.mjs`, `xr-scale.mjs`, `box-walls.mjs`,
`collision-selection.mjs`. `DEFAULT_STEP_HEIGHT` is re-exported from
`walking.mjs`; move its import to `navigation-settings.mjs`.
