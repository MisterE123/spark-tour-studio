# Manual acceptance

## Assets and the scene list (issue #42): Windows-only checks

Run these on Windows with the packaged editor (or `npm run build` then `npm run editor`) and a copy of a real project. They cover what the browser checks cannot: Explorer, the Recycle Bin, native dialogs, real disks, touch and Narrator. Write the date, the build and the result after each line. Not yet run.

Files on disk (T2):

- **Show in folder** opens Explorer with the file selected, for a file in the project folder and for a linked file outside it (Assets tab and the scene menu).
- **Delete…** on a not-used file in `media/` moves it to the Recycle Bin, and it can be restored from there; Studio shows it again under Not used after a restore.
- On a OneDrive folder and on a network share, a failed move to the Recycle Bin leaves the file in place and shows "Studio couldn't move it to the Recycle Bin, so it was not deleted."
- On a network share, find out whether Windows deletes the file permanently while reporting success (no Recycle Bin there). Record what happens; Studio must not report "in the Recycle Bin" for a file that is gone for good, if this can be told.
- A project opened through an 8.3 short path (for example under `%TEMP%` as `C:\Users\LONGNA~1\AppData\Local\Temp\…`): Show in folder, Delete…, Find file… and Add files… still find the right files.

Adding and finding files (T2, T5, T6):

- **Add files…** with several files at once, one of them a downloaded SOG zip: all arrive under Not used, the zip as an object or scene files, with their original names.
- Move a linked object's folder in Explorer, return to Studio: **Missing** appears without reopening the project; **Find file…** repairs it without a tour change ("Unsaved changes" does not appear).
- Drag a picture from Explorer onto an asset field (cover, scene picture, image block): it is copied into the project and used.
- The native file dialogs of Add files… and of each asset field's chooser offer "Files Studio can use" for that field's kinds, then each kind on its own (pictures for a picture, sounds for a sound, …).
- In an object bubble's field, **Convert from PLY…** queues the conversion and the finished object is attached to that bubble (the import queue's **Show in Assets** selects it).
- The Asset inspector plays a sound and a video preview, and stops it on selecting another asset.
- **Tools → Validate project** with two missing files: one line "2 files are missing." with **Show in Assets**, which opens the Assets tab on Missing.

Scene list and menus (T4, T5):

- Touch screen: hold a scene row 300 ms then move to drag it; holding 500 ms without moving opens the row menu instead. Both on the Scenes list; the menu also on the Assets list.
- Narrator reads each scene row as "{number}. {name}, start scene, scene files missing" as applicable, announces "Picked up…/over…/Dropped…" during an Alt+↑/↓ move and a keyboard drag, reads the asset rows with their kind, size and places, and reads each row menu's items, including why a disabled item is disabled. Check the rename field is read while renaming a scene and an asset.
- **Delete scene…** on a scene whose files are being replaced: the dialog says the replacement stops; after Delete scene the import job is cancelled and nothing is added back.
- **Edit → Delete selected** with the Assets tab open removes or deletes the selected asset through its confirmation; **Duplicate selected** is disabled there.

## Voxel collision generation and upgrade

- Use a copy of a real project. Open a scene with authored shapes and a clear walking start, then choose **Tools → Set up collision**. Test **Automatic** on a small Open scene and a broad outdoor scene. Record selected Gaussians, chosen voxel size, file size, generation time and warnings. Compare a finer setting and change the opacity threshold on a scene with transparent splats.
- Test a closed Room with floor, ceiling and walls. Try an open boundary and a start without clearance; inspect the warnings. Cancel a run, retry, and verify the result belongs to the scene you started on.
- Move, rotate and resize add/remove boxes and balls. On a rotated box, drag each face and verify the opposite face stays fixed. Check undo/redo and save/reopen. Verify **Use the whole scene** adds one ordinary box around the scene that can be edited, and that a left-out shape always wins over a walkable one.
- Collision panel on real scans (T10): with Show collision on, check the ground line and the fence at 5 m and at about 200 m from the area, from inside and from outside; they must stay readable and must not shimmer. Do this on the graveyard scene (boxes 12 to 37 m) and the aerial scene (a ball of 93 m radius).
- Tilt a box with **Rotate** on a real scan: the outline on the ground, the plan from above and the generated collision must agree, and Rotate must feel right with the handles shown. Open an old project with a tilted box and check nothing is straightened.
- Look at the dimming outside the area on a bright scene and on a dark scene: the area must stay readable on both, and the splats inside must keep their colours.
- Drag the sliding wall handles on a box: each wall follows the pointer, the opposite wall stays fixed, and the handles stay comfortable to grab at 5 m and at 200 m. Check Move and Rotate with handles shown on a touch-sized window.
- On a sloping site, generate collision and walk up and down the slope; look at where the ground line and the plan place the floor, and note any warning the panel shows.
- Open the owner's projects and note any in which the order notice appears (a walkable shape that used to fill part of a left-out shape back in). Check the walking-start warning by moving the starting view outside the area with Walk on.
- Save and reopen. Confirm each generated scene points to `colliders/<id>/scene.voxel.json` and has `scene.voxel.bin` beside it. In a portable export, check both files and run offline. In a referenced export, relocate both files under `collisionBaseUrl`; test both requests from the viewer origin with CORS enabled.
- In a copy opened in the voxel viewer, verify an old `.collision.json` or `.glb` does not enable Walk. Regenerate the scene and test Walk. Move, turn or rescale it and check that the stale collider is not used. Regenerate at the new transform and check the overlay and movement alignment.
- In the visitor viewer, start in Viewpoints. Confirm it does not request the collision pair. Enter Walk or Free fly and verify the pair is requested as complete files. Remove the binary in an expendable hosted copy, return a real 404 and verify the viewer reports a collision load failure instead of enabling Walk.

## v1.18 web viewer polish

- On a cold desktop visit, try the optional guided introduction, skip it, replay it from Help, and revisit the site. Test each mode and touch override. Check that the invitation is noticeable without blocking entry or the scene directory and that guidance can be dismissed. Ask a visitor unfamiliar with 3D controls to navigate between views and open content.
- Click scenery and bubbles with the cursor free: ordinary clicks must never capture it. Free drag should grab the scene, right drag should pan. Choose Mouse look deliberately, check its indicator and center dot, then Escape. Open settings/content or switch scenes/modes while captured; the cursor must release.
- In Free fly, compare Space with E and Shift with Q, including pitched camera movement. In Walk compare Space/E jumps and Shift/Q crouches, low ceilings, landing, arrow/WASD equivalence and held keys. Test keyboard focus on inputs and menus.
- Adjust Glass shade, save/reopen/export, and compare light and dark captures, title/search surfaces and numerical inputs. Check local theme settings also reach Quest popup panels.
- On Quest 3/3S, read a long multi-block popup. Scroll continuously with the left stick and held Up/Down buttons, select wide/tall photos to enlarge, return to the same position, and close. Check clipping, both eyes, captions, missing/slow images, content replacement, repeated scene switches and stable XR session identity. Inspect text size and panel distance on hardware.
- Move/rotate/resize many add/remove collision shapes on a large streamed capture. Compare dragging responsiveness and check tint accuracy after selecting, reordering, removing, undoing and switching scenes. Generate voxel collision and verify it respects the authored areas.

## Publishing destinations and large uploads

- In **Publish**, choose **A folder on this computer** on a machine without Git and without signing in. Confirm the folder includes Launch Tour.exe and has no `.git` unless you chose a folder that was already tracked. Publish again into the same folder after a change; a file added to the folder by hand is still there.
- Choose a folder with `git init` already run: the panel says it is tracked; three publishes give three versions; Put back works; nothing was sent anywhere.
- Publish the same project to GitHub as well. Each destination keeps its own state; **Change** shows both. Reopen the project and confirm the destinations persist. The authoring branch must remain unchanged.
- If writing a folder stops part way through, publish again to finish it. On GitHub, stopping is safe: GitHub does not change until everything has been sent. A tour over 300 MB: disable the network during upload, then Continue upload completes without starting again.
- Try a multi-gigabyte first **Online backup of the project** (Tools → Tour history) whose individual files are all below 100 MiB. Interrupt after a completed upload batch, retry, and verify the final original commit matches GitHub. The temporary upload branch should disappear after success. Historical private files and oversized individual files must fail before any upload.
- Revisit a large collider, including after a browser restart on the same site origin, and compare route readiness with the first visit. Changing geometry/alignment must rebuild routes. Verify normal manual walking and pathfinding when browser storage is unavailable. First physics setup and route generation still require computation.
- On Quest, repeat scene switching, collision, cached route loading, controller selection and session exit/re-entry. Check the glass sharing header at narrow window widths and when its body is scrolled.

## GitHub connection and the web page

- Use a fresh editor profile and complete browser sign-in with the one-time code, from Publish or from Tour history's online backup. Test copying/reopening the sign-in page, cancellation, expired codes, offline startup, sign-out and an existing GitHub CLI login. Verify that no token enters the project, a published folder, renderer state or diagnostic logs.
- Create a private test repository (the default) and, separately, a public one. From Tour history, back up saved versions, make an annotation change, save another version and back up again. Verify the remote branch matches the saved commit. Test missing permissions, a newer remote branch, historical private files and large initial uploads.
- Publish a small multi-scene tour to GitHub with **GitHub also serves it as a web page** turned on, then share its HTTPS address. Test desktop, mobile and Quest WebXR on the real site, including range requests. Update content and publish again; earlier versions remain. If GitHub refuses the page on a private repo, the files stay private.
- Publish without enabling tour history. Check the ordinary project files are unchanged, preferences are ignored/private, and no launcher/editor/recovery/authentication files are uploaded. Verify Save As and project reopening retain the chosen destination. Save As to a new folder: the first publish asks where; choose somewhere new; the original repository is unchanged.
- Connect a project to a tour already on GitHub. Reject a name that already has something else, or Pages already serving a different website. Check a successful upload followed by a web-page plan or permission error is reported, with the files still on GitHub.
- Test the 1 GB web-page limit and the 100 MiB Git limit, and hosting scene files somewhere else with HTTPS, CORS and range streaming. Keep CDN uploading a manual step for the host.

## Tour history

- Enable history for a tour with external RAD/chunk, image, collider and custom HTML references. Save a named version and confirm the local copy includes required files while the original assets remain intact. On a machine without Git, ordinary editing and publishing to a folder on this computer must remain available; install or choose Git to enable history.
- Edit annotations, add a scene and save another version. Compare and restore the earlier version with additional unsaved changes. Confirm a checkpoint and restore commit are appended, later history remains recoverable, and historical scene bytes render after restore. Repeat after moving/cloning the project and deleting the original external asset locations.
- Use an external Git client to stage an unrelated file, then save a tour version in the editor. Confirm that file remains staged and outside the tour commit. Existing remotes must not be silently replaced when you use **Online backup of the project**.
- On a large real tour, inspect the size and the GitHub web-page limit in the Publish panel. Confirm missing/remote assets are marked unmeasured, Launch Tour.exe is excluded from the GitHub size, and the warning does not block publishing to a folder on this computer.

## v1.11.4 shared performance settings

- Save a tour with ExtSplats enabled as a custom adjustment while its named Balanced preset has ExtSplats disabled. Export, launch and share over HTTPS. On Quest 3, open Settings immediately on a cold visit: performance controls should wait for configuration, then show ExtSplats enabled. Change Resolution cap or Detail multiplier and verify precision stays enabled. Repeat after a scene change and reload.
- In VR, change quality through the controller menu, then inspect browser performance settings after exiting VR. The controls should reflect the current quality without reverting precision. Compare coordinate banding against compact storage on the actual large capture.

## v1.11.2 live edits and XR polish

- With the voxel overlay enabled, change scene position, rotation and scale. Check that collision is not used at the new transform. Undo to the original transform and check that the loaded collision can be used again.
- On Quest, enter directly into the tour, open the compact menu with grip/wrist, and confirm ray targets and text are comfortable. Select viewpoints across walls in Free fly and Walk; a temporary transition fade must clear. Deliberately lean through geometry and confirm the physical-head fade still works.
- Open a bubble containing text, wide and tall images, rich-text images and several blocks. Scroll through every block with the left stick or held scroll controls, check correct aspect ratios/captions and photo enlargement, and verify usable controls after a failed image request. Rapidly close or scroll while images load.
- Search-jump to information bubbles in another scene on desktop, phone and Quest. Confirm a nearby valid position facing the bubble, with physical headset pitch/roll unchanged. Check the full-screen cover behind the glass title/search panels on short/tall windows and mobile. The directory should initially show Scenes in tour order; select Views/Bubbles/All to search other content.

## v1.11.1 hemisphere backgrounds

- Open an existing solid-color scene and confirm both hemisphere pickers initially show its old color. Set distinct upper/lower colors and look above, below and across the horizon; check a soft transition, phone layout and both Quest eyes.
- Move far from the origin, fly up/down and turn the headset. The horizon should stay world-up without parallax or a sharp boundary. Match both colors for a uniform background.
- Adjust colors while streaming a scene, undo/redo, save/reopen and export. Check foreground annotations/camera/streaming are retained and that exported viewing works offline. Switch between hemispheres, panorama, splat and old single-color scenes; verify cleanup and rapid changes.


## v1.11 tour directory, ordering and help

- Select scenes in Tour order and move them up/down. Check boundary controls, undo/redo, name browsing, save/reopen and export. Splash scenes, visitor scene chooser and Quest scene menu should follow the saved order; stable links and the chosen starting scene should stay intact.
- Search the splash directory by scene, view name, description and bubble content words. Check duplicated names across scenes, empty results, a large tour and phone scrolling. Unlisted viewpoints should stay absent. Select results in other scenes and during failures; retry should complete the original destination visit.
- Visit information and link bubbles in Viewpoints, Free fly and Walk. Information opens its popup; a link-bubble result should go to the marker before its link is selected. Check nearby clearance, floors, walls and rough terrain. In Quest, verify preserved physical tracking and XR session identity through destination visits.
- Place bubbles partly in rough ground or at mesh edges. With occlusion enabled, slight surface burial or a visible rim should remain visible; broad obstructions should hide them after repeated checks. Try sparse LoD updates, movement and the occlusion checkbox separately.
- Justify paragraphs/headings, mix alignment with links/lists/images, undo/redo, reopen and export. Verify popup and page alignment in desktop/mobile browsers, including Firefox. XR continues to use structured text panels.
- Open Help → Distribution instructions and About & licenses. Verify the version matches the EXE; follow the website, CDN and Launch Tour.exe steps using a fresh export and another network device.

- Throttle a scene load: its thumbnail/cover and progress bar should appear until scene preparation finishes; repeat with a missing thumbnail, failed scene, rapid scene changes and VR. The preparation bar must clear on failure or success. New bubbles should have empty text.

## v1.10 interface and bubble visibility

- Resize and hide/restore each editor panel. Restart and confirm the layout returns. Reset layout and use divider arrow keys.
- Search a scene with hundreds of bubbles; sort by name, camera distance and created order. Select duplicate names, filter types and create a bubble while a restrictive filter is active. Confirm selection does not move the camera; Frame does.
- Rename destination scenes/views and verify automatic link bubble labels in the editor, exported viewer and XR.
- Verify 0% bubble translucency over bright and dark surfaces. Increase distance fade, check the displayed cutoff distance, and confirm faded bubbles let walking clicks and XR rays through.
- Toggle Hide obscured bubbles on/off. Test inside/outside walls, surface-attached bubbles, transformed scenes, sparse captures and newly streamed details. Check that the selected editor bubble remains visible and that disabled culling restores ordinary distance visibility.
- Type formatted content with headings, lists, quotes, links and local images. Undo, reopen and export; confirm formatting/media survive in the popup and individual page. Check long content, image width, scrolling and links on mobile/Quest.
- On Quest 3/3S inspect the new dark glass menu, icon faces, navigation controls, distance/occlusion picking and rich-content panel scrolling on a representative capture.


## LichtFeld scene

- Create a project and import the known-working `.rad`. Verify orientation, scale, colors and detail while moving.
- For chunked RAD, verify companion requests and missing-chunk Retry behavior. Test a monolithic file on a range-capable CDN.
- Add two more scenes; switch rapidly and repeatedly. Inspect memory after stabilization and verify old scenes stop streaming.
- In a scaled, rotated scene, use **Place bubble on scene** off center. View it from the side and verify the bubble sits just in front of the nearest collision wall. Repeat outside collision coverage on a visible splat surface. An empty click should place it 0.5 m from the camera along the click direction. Check Escape, Undo, gizmo movement and save/reopen. Run `node scripts/bubble-placement-check.mjs` after the build for the placement checks.
- Exercise a scene with large coordinates. Compare compact storage with Extended splat precision in performance settings; check whether coordinate banding disappears without moving the authored annotations.

## Quest 3 / 3S WebXR

- In an exported tour, enable **Share on this network** and open the launcher HTTPS address from Quest Browser on the same Wi-Fi.
- In Walk, hold a trigger and observe the curved arc. Release on a green floor target with standing room; verify the feet land correctly. Aim at a ceiling, a narrow ledge and an obstructed landing; confirm invalid aim does not move you. Check a taller headset pose under a low ceiling.
- In Free fly, aim at a floor and a wall in a generated scene. Release only on a valid target and check the head arrives clear of geometry. In a scene without collision, verify Free fly can aim at splat surfaces.
- Verify controls on both sticks, turning, grip menu and bubble selection. Trigger clicks on menu items or bubbles must not teleport. Test physical head penetration, scene changes without leaving XR, and headset recentering.
- Check panel readability, long-text scrolling, image rendering and browser fallbacks for custom HTML. Exit and re-enter XR and test on a representative large scene.

## Export and other devices

- Open a folder published on this computer on Windows without Node.js installed, with networking disabled. View scenes and local pages; stop through the launcher control tab.
- Reopen that published folder in the Windows editor on another machine.
- Host beneath a URL subdirectory. Change only hosting JSON to serve splats from a separate CORS-enabled origin.
- Try mobile touch controls and responsive panels in Android Chrome and iOS Safari; WebXR availability is browser-dependent.
- Validate custom-page relative assets and scripting under the iframe sandbox. Check imported pages for dynamically constructed external requests before claiming offline operation.

## v1.4 acceptance
- Use a copy of a representative large capture converted to streamed SOGS. Keep the source unchanged. Run the voxel generation and movement checks above on real hardware.
- Select viewpoints during desktop and Quest viewing. Confirm smooth arrival, tracking preservation, flight cancellation with manual movement, and the optional fade setting.
- Confirm no viewpoint bubbles appear; content bubble captions remain readable near and far.
- Import scene and viewpoint audio. Check looping, volumes, mute, selection changes, scene cleanup, save/reopen and a portable export offline.
- Check VR ray tips, both controllers, menu Options, swapped sticks, vertical motion and all turning settings on Quest 3/3S.
- Close the editor using X with saved changes, unsaved changes and an active conversion. Exercise save, discard and cancel.

## v1.5 performance tuning
- Test Balanced, Lightweight, High detail and a saved custom preset against a real large LichtFeld capture on desktop and Quest. Compare frame rate, streamed detail, visual artifacts and memory use.
- Check SH changes on a capture containing view-dependent color, sorting lag with a larger interval, and splat culling near/far from surfaces.
- Apply different XR foveation values while a headset session is active and verify that tracking/session identity persists. Confirm desktop resolution cap is restored after leaving XR.
- Transfer a named preset file between two project folders; set it as default, save, reopen and export. Test the export under a subdirectory and offline.

## Scene import queue

- Select multiple large real RAD/PLY files, add another batch during a running conversion, and confirm only one converter runs at a time. Check progress, responsive authoring and Save.
- Pause during a conversion, cancel a waiting item and an active item, retry, and confirm cancelled files never add scenes. Retry a failed file after repairing its chunks.
- Save/reopen completed scenes and export their chunks. Close with work pending: Cancel keeps the queue running; Save and close cancels unfinished imports and retains completed scenes. Pending jobs do not resume after restart.

## Walk, Free fly and click-to-walk

- Test with the viewer on a generated scene. In Walk, climb a low step, detour around a wall and check a low ceiling. Verify the 0.3 m default and the 0.1–0.5 m setting limits. Raise and lower the setting across a known riser and compare both manual stepping and route selection. Check that a separate manual jump works and does not repeat while held.
- Hold crouch, move through a low passage and release below a ceiling. Confirm you stand only when there is clearance. Verify the authored view height on desktop and mobile and physical headset height in VR.
- Click a reachable floor behind an obstacle and follow the route to its end. Click an invalid surface and look for the brief refusal marker. Click a bubble and make sure it opens instead of starting a walk. Steer, press Escape and choose a new destination to check cancellation or replacement. Deliberately look away while following a route; the camera should stop turning for you without cancelling the walk.
- In Free fly, move into walls and floors and along ceilings; check that movement slides without gravity. Verify authoring can fly freely and that visitor Free fly is unrestricted on a scene with no collision.
- On mobile, exercise touch look, the movement pad, crouch/jump and vertical flight. Release each touch outside its control and verify movement stops. Check Automatic, Always show and Hide.

## Typed viewpoints and thumbnails

- Open an older tour: existing viewpoints should be photospheres. Verify default scene thumbnails are captured at the starting camera pose; changing the start uses that view’s screenshot. Test refresh and custom-image override, save/reopen and export.
- Author each camera type in a transformed scene. Frame geometry; drag position/center/radius, orbit-angle endpoints and slider plane-size handles. Move/rotate the slider plane, undo/redo, save/reopen/export and inspect numeric values.
- Preview on desktop and touch: photosphere position stays fixed; orbit radius and angle limits hold; slider stays on its plane and optional rectangle. Verify smooth transitions and interruption.
- Enable idle animation for each type, including a starting pose near a bound. Motion should start continuously, remain bounded and stop on visitor input; reselecting resumes it.
- On real Quest, verify persistent session identity, physical head tracking, controller interaction, menu pause, transitions and idle movement comfort.

## 1.8.2 bubble authoring

- Verify no Pages tab or content-library navigation remains. Create content bubbles, edit their blocks directly, import/drop images and import custom HTML in the Bubble inspector.
- Verify each new content bubble is independent. Copy older content, remove a bubble without damaging another bubble referencing that content, undo/redo, save/reopen/export and open its content in the viewer.
- Verify height control occupies only the normal scene inspector and no floating Preview panel remains. Viewer uses the saved scene height with no visitor height slider.

## 1.8.3 content and glass

- Rename a content bubble: its popup uses that label with no second title field. Check old bubbles sharing content remain independent after rename.
- Preview and export paragraphs, local/remote images, captions, links, embeds and custom HTML. Verify compact popup sizing, scrolling and custom-page scene/viewpoint/close messages.
- Check tinted glass contrast over bright and dark splats, numerical inputs/sliders, mobile controls and real Quest panels.
- Close the editor after content editing and verify save/cancel/discard behavior. If a breakpoint crash recurs, retain `%APPDATA%\spark-tour-studio\diagnostics` and record the action/version.

## 1.8.4 clear glass

- Move through bright and dark areas: editor panes and visitor controls should show neutral blurred scene colors without a fixed blue/green fill. Inspect text readability and pointer selection with the full canvas under the editor panels.
- Check neutral panel translucency and legibility on Quest. Reduced-transparency preference intentionally uses solid neutral panels.

- Check portrait and landscape popup photos: each nearly fills the popup width, retains proportions and scrolls when tall.

## 1.9.0 backgrounds

- Under Scene → Background, choose each type, save/reopen and export. Select panorama images via drop/file/URL; rotate them. Select a streamable RAD and align its world-space position/rotation/scale separately from the foreground.
- Walk/fly through a scene with a splat background: confirm background positioning/parallax, foreground collision and shared performance tuning. Switch scenes during loading and after failures; check retry and no old background remaining.
- Verify backgrounds and glass on Quest without an XR session restart. Check pano orientation, splat alignment, memory pressure and contrast over bright/dark backgrounds.
- Host under a subdirectory and move foreground/background RAD assets to a CDN through hosting configuration; panorama/media paths remain independent. Test a portable export with external networking blocked.

## 1.9.1 mode switches

- Move away from the entry: switch Viewpoints → Free fly/Walk and Free fly ↔ Walk. Verify position/facing retention where valid, nearby grounded placement, walking-start fallback when no local floor exists, and remaining in the previous mode when neither placement works. Check slopes, walls, transformed colliders and low ceilings.
- Visit another viewpoint, move away, then return to Viewpoints: it should return to that view. Verify deleting that view falls back to an existing entry/first viewpoint.
- Move/look in the editor, enter Preview and return to Edit. Camera should stay put, including before the starting thumbnail finishes. Selecting a saved viewpoint explicitly should still use photosphere/orbit/slider controls.
- Confirm distinct info / outgoing photograph / stacked-location bubble icons on mouse, touch and Quest. Check slightly darker glass over bright and dark scenes and preserved physical head tracking when switching modes in XR.


## Scene modes and unlisted entry points

- In Viewpoints, follow a Change scene bubble to an unlisted door in a Walk scene. Return through a second door to an unlisted exit in the first scene. Check that both directions leave the visitor walking at the door, with immediate free look and no active viewpoint. Repeat in Free fly and with a Go to viewpoint bubble. Verify that switching back to Viewpoints brings back a listed view.
- On a sideways scan, drag a listed photosphere horizontally. The camera should turn at constant pitch. Check an unlisted entry in a Viewpoints-only scene too. The visitor should be able to look around from the fixed position.
- Select Free fly, Walk or Viewpoints; change scenes from the scene picker and scene bubbles. The destination retains that mode when enabled; unsupported or invalid Walk destinations fall back to an enabled usable mode. In Walk, ordinary scene arrivals use walking start; an explicit bubble destination grounds near that entry.
- Uncheck Listed in visitor views on a scene entry. Save/reopen/export; verify it is absent from the browser view strip and Quest Views menu but scene entry and direct bubble links still reach it. Unlist every view and verify scene entry continues to work without visitor list buttons.
- In Quest, switch scenes repeatedly and rapidly in each mode, retry a failed destination, and verify the XR session remains active and movement works in the new scene.

## ExtSplats and PLY re-import (v1.10)

- Enable ExtSplats, change numeric controls and rename the draft; close/reopen settings and switch Tour/Delivery/Performance tabs. Confirm the draft and live scene precision remain unchanged. Save a new preset, set it as default, undo/redo, save/reopen and open another project; verify stored/default values apply intentionally.
- Compare a large-coordinate capture with Extended splat precision off/on, using the same view and detail budget. Check banding, foreground/background alignment, memory use and Quest frame rate. Change presets repeatedly during loading and VR, and verify the canvas/XR session and camera pose remain continuous.
- Re-import an annotated scene from an updated PLY in the same coordinates. Confirm bubbles, content, views, transforms, collider and navigation settings survive save/reopen/export. Edit annotations while conversion is queued/running; those edits should remain. Cancel or fail a conversion and confirm the previous RAD still works. Changing/deleting the target before completion must not recreate it or replace a newer source.

## Walking look takeover (v1.10.1)

- Follow a route on desktop and phone. Tiny look jitter should retain automatic turning; after 12 accumulated pixels of deliberate look, walking continues without pulling the view direction back. Check left drag, captured mouse movement and touch drag, including several small events and input while the path is loading.
- Select another destination and confirm automatic turning returns. Manual movement or Escape still cancels walking. Verify real Quest head tracking remains independent of route direction.


## Movement speed and scene scale

- Authored navigation: base 4 m/s × scene 0.5 × visitor 2 must move at 4 m/s in Walk and Free fly. Switch to a scene factor of 2; the visitor choice must remain 2×. Reopen/export and repeat.
- Quest VR scales: compare scene 2× / viewpoint 3× with 1×. Verify apparent world size, eye separation, tracked room motion, readable panels, controller rays, teleport, native history scrolling and linked scene buttons. Move to a view with another factor, switch movement modes, change scenes, then exit/re-enter VR. Preserve session identity across scene links, restore desktop scale after exit, and retain splat/collider alignment throughout.
- Viewpoint history: author rich text with images and local linked files; disable/re-enable, undo/redo, save/reopen and portable export. Verify panel close/reopen, long-content scrolling, short-content fit, mobile layout, unlisted destination viewpoints and deletion of linked scenes/viewpoints. History must not block scene input outside its own panel.


## Viewer full screen

- On an Android phone (Chrome) in both orientations: More, Full screen. Check the browser bars go away, the scene pill, More, the bottom row, its handle and the pads clear the notch, rounded corners and gesture bar. Open Scenes (landscape: the sheet ends above the bottom edge and scrolls), Settings, a bubble page and the guide. Rotate the phone and leave with the back gesture: More must then say Full screen again.
- On an iPhone (Safari) More has no Full screen entry and the welcome page has no Full screen button. On an iPad (Safari) both are there and work.
- On desktop: Full screen in the tools beside Settings, then F, then Esc. During Mouse look press F, then Esc once and check both the cursor and the window come back. Enter VR from full screen with a headset, leave VR and check the label matches the window.

## Mixed-scale defaults, compact mobile and resilient XR

- Set Tour bubble fade 25m, leave a room inherited, and set an aerial scene to 40×. Verify effective 1000m, explicit distance, no-fade and reset; save/reopen/export. Old strength-based projects retain their original fades before editing. Check scene occlusion/translucency/size overrides.
- Set tour walking height and step height. Inherit both on one scene, override them on another, then restore inheritance and export. Check that changing step height changes movement and route selection without rebuilding the collision files.
- On desktop, open the scene name. Check pictures, the current card, arrow keys, Home/End, Escape and focus return. With nine or more scenes, filter and clear the results. Select a card and confirm the scene changes. A single scene has no opener.
- Change movement modes and views in the bottom row. Open the view pictures, step through them and close the reel. During a collision download the previous mode stays selected. Switch back to cancel the pending choice.
- In Walk and Free fly, use Mouse look and ? at the bottom left. Confirm capture, the center dot and the note at the bottom right. At 1024 and 1199 pixels the note should sit above the row. Escape releases the mouse. Open Help, start the guide and try Mouse look there.
- On an iPhone and an Android phone, check both orientations. Tap the scene name to open the sheet. Check the filter stays at 16 px without zooming, the focus stays inside and the sheet clears the notch, home indicator and browser toolbars. Check portrait and landscape with the keyboard up.
- Touch the scene or hold a pad. Check that the row goes down, its handle stays reachable and the pads stay in place. Tap the handle and repeat. Leave the row down during a pending mode change, then change scenes and confirm the new scene raises it. Check More, Home when available, Help, Settings and Enter VR when supported. Open a bubble page and scroll landscape Settings.
- With VoiceOver and TalkBack, check the scene opener announces the current scene, the sheet returns focus, the selected card is announced, and the handle announces Movement and views and its expanded state. Swipe through the collapsed row and record any controls still reached. Repeat with reduced motion and enlarged text.
- On Quest 3/3S, enter an auto-animated Orbit view: no automatic rig rotation or movement. Right-stick turning pivots at the tracked head without orbit snapping; left-stick movement stays constrained and keeps physical look direction. Triggers select bubbles in Viewpoints; Walk/Free fly teleport remains available.
- Enter a scene with Viewpoints disabled and verify its raw entry does not attach an orbit navigator.
