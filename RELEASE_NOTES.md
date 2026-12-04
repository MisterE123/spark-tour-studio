# Unreleased

- Publish from the **Publish** panel. Choose **A folder on this computer**, **GitHub**, or (later) **Cloudflare**. You can use more than one place; each keeps its own setup. A folder on this computer holds the complete tour and Launch Tour.exe. GitHub keeps every version and can also serve the tour as a web page (off until you ask; private by default). The Publish panel shows the size and, for GitHub, the 1 GB web-page limit.
- **Tools → Tour history** is only for saved versions of this project and **Online backup of the project**. Publishing is no longer in that dialog.
- Issue #42. Manage scenes in the scene list: drag to change the order, or right-click a scene (or use its … button) to rename it in place, set it as the start scene, duplicate, move, replace its files, show it in its folder or delete it. The list always shows tour order, with each scene's number and a Start pill on the start scene. The sort and arrow controls above the list, the Scene inspector's Move up, Move down and Delete scene buttons, the Splat source box, Relink SOGS and Tour settings' Starting scene list are gone; the Scene inspector shows a Scene files line instead. Replace scene splat is now **Replace scene files…** everywhere.
- Issue #42. A new **Assets** tab lists every file the tour uses and every file added but not used yet, with where each is used. Replace a file everywhere at once, rename it, show it in its folder, remove it from the tour, or delete files no longer used (to the Recycle Bin). Every file chooser in the editor is now the same asset field. **Tools → Validate project** now reports missing files in one line with **Show in Assets**. **Edit → Delete selected** acts on the selected asset while the Assets tab is open.
- Issues #14 and #19. Choose scenes by picture from the scene name. Movement modes and views share the bottom row. On phones, touch the scene to lower the row and tap its handle to restore it. Existing tours use the navigation when published with this viewer.

Upgrading a tour:

- Tours do not change: the start scene, scene order and every file keep working as before. Studio may add names for added files to the tour file (`assetNames`); older Studio versions ignore them.
- Open **Publish** to finish or reconnect a tour you already published. Existing GitHub destinations and local website folders should be found again; you should not have to set them up twice.


# 1.26.0

- Fix Walk and Free fly seeming not to respond in a published tour. A scene that opens in Viewpoints now downloads its collision as soon as its first view is on screen, instead of when the visitor first chooses Walk or Free fly. A visitor who chooses one before the download ends sees the button pulse and a notice such as "Getting Free fly ready · 42%", and can go back to Viewpoints. While a visitor waits, the scene's detail downloads give the connection to the collision and resume afterwards. Before, the click showed nothing until the download ended, which took 20 seconds or more for a large scene on a slow host.
- Redesign the Collision tab (formerly Mesh; Tools → Set up collision, formerly Generate collider). A status box says whether collision is ready or has changed since it was generated, and warns, with a link to where it is fixed, when the walking start is outside the area, nothing is inside the area to stand on, or a scene is set for Walk or Free fly with no view inside the area. **Use the whole scene** adds one ordinary box. Shapes are grouped as Walkable area and Left out; a left-out shape always wins, so shapes no longer have an order. A selected box has a Move / Rotate switch and may be tilted; position, rotation and size are under Exact numbers. A plan from above shows the area, the walking start and the camera. Check offers Show collision and Walk from the walking start. The panel never changes the walking start or the scene's modes.
- Draw the area in the scene with outlines on the ground, a fence at its edge, and the splats outside it dimmed.
- Import SOG scenes in about half the time. All detail levels are now built from one pass of halvings instead of starting each level again from the original splats. On a desktop GPU a 15 million Gaussian scene with five levels and the headset overview takes 20 minutes instead of 38, and a 6.5 million one 8.5 minutes instead of 16. The files written are identical to before, byte for byte.
- Add a log history to Studio. The status line at the foot of the editor and each import job open a window with every message so far, with times, that scrolls, can be selected and has a Copy button. Repeated messages and progress counts are grouped.
- Fix the Cancel button of a collision job, which could miss its click while the progress text changed.

Upgrading a tour:

- Publish a tour again from this version for its visitors to get the Walk and Free fly fix. Scenes do not need importing again.
- Collision shapes no longer have an order: a place is in the area when it is inside any Walkable area shape and inside no Left out shape. A scene that added a shape back inside one it had left out covers less than before; the Collision tab says so once for such a scene. Collision already generated stays in use until it is generated again.

Verification: Windows CI passes on the release commit. The Walk and Free fly fix was run over a real exported tour in a browser held to 500 kB/s on a desktop GPU: a visitor who chooses Free fly at once waits 12.7 seconds for a 5.9 MB collision file (70 seconds before the detail stream gave way, and no notice at all in 1.25.0), 3.4 seconds at 2,000 kB/s, and detail resumes afterwards. The faster import was compared with the previous converter on three real scenes (2, 6.5 and 15 million Gaussians) and on the CPU path: every output file has the same SHA-256. The Collision tab was checked on Windows with a desktop GPU from source and packaged: the editor check passed 10 times running from source and 5 packaged, the end-to-end panel check passed both ways, and the area drawing, dimming, handles and plan were looked at in two real scans from inside and outside the area, at 5 m and 200 m. The log window's checks passed on Windows, including the Windows clipboard. Not done: nothing in this release was tried on a headset, and the hint to come closer before resizing a small shape is not built yet.

# 1.25.0

- Replace collision, walking and navigation with a voxel system. Studio generates one voxel octree per scene on the GPU from the authored collision area: 5 cm voxels for ordinary scenes, coarser automatically for very large areas, in under a minute per scene on a desktop GPU. The options are detail, scene type (open or room) and opacity threshold.
- Walk uses a capsule with gravity, steps, crouch and jump. Free fly collides with a sphere. Click to walk finds a route around obstacles and marks a spot it cannot reach. VR teleport aims with an arc and shows green or red at the landing.
- In VR, the wrist hamburger and the left controller's menu button open and close the tour menu, as grip does. With hand tracking, pinch with the left hand over empty space and drag sideways to turn; the scene follows the hand.
- Rename Drone to Free fly. Scene bubbles can be selected with the VR pointer from wherever they are shown.
- Show only the performance settings that automatic tuning leaves to authors: automatic detail and target frame rate, resolution cap, color detail, detail budget, detail distance, and VR foveation and resolution scale. Values stored for the removed settings still apply; the performance panel counts them and can reset them.
- Rendering: update Radix. Surfaces that stay in view keep their detail through a snap turn. A slow desktop reaches a workable budget and carries it to the next scene. A headset gives up and takes back detail by steps, and a teleport no longer costs it detail. A still 2D view no longer flickers between two levels of detail at a tight budget.
- Remove Rapier, Recast and the Pyodide mesh engine. The built viewer and editor files shrink from about 58 MB to about 4 MB.

Upgrading a tour:

- Generate collision again in every scene with **Tools → Generate collider**. Colliders from earlier versions (`.collision.json` and `.glb`) are ignored, and Walk stays off in a scene until its collision is generated again. A scene whose position, rotation or scale changes afterwards needs it generated once more.
- The walking step height now means the gap kept under the visitor's body, so anything lower is walked over. The default is 0.3 m and the range is 0.1 to 0.5 m. A step height tuned for the old system (its default was 0.53 m) lets visitors step up onto half-metre obstacles; reset it unless that is wanted.

Verification: the full Windows CI suite passes on the release commit. Collision was generated in Studio on a desktop GPU for all seven scenes of a real tour (5 to 18 million Gaussians selected per scene, 16 to 56 seconds each), and the exported tour was walked and flown on desktop. On a Quest 3 the owner confirmed teleport, collision and the detail fixes, and tried the hamburger toggle and the pinch turn. The left menu-button binding and the reversed pinch direction were added after that session and are covered by emulated-headset checks only. Some detail churn remains in the Quest's 2D browser window.


# 1.24.0

- Make Radix the Studio preview and exported viewer renderer, with WebGPU and WebGL2 support.
- Import streamed SOGS scenes or single-file SOG archives. Convert source PLY in Studio using the bundled converter, which offers GPU processing and a CPU option.
- Inspect single-file SOG objects from content bubbles in the browser and in VR. Configure streaming detail by scene and viewpoint.
- Generate collision meshes from SOGS and ship the viewer, workers, and required notices with portable tours.

Existing RAD projects remain editable in Studio. Use **Replace scene splat** with an equivalent SOGS source or convert the original PLY in the same coordinate system. Replacement keeps authored views, links, stories, alignment, audio, and colliders. Previously exported tours keep their bundled viewer.


# 1.23.0

- Improve VR teleport responsiveness, cancellation and tracked-controller recovery. Fix the cached-query loop that could freeze walking teleports, and validate Drone destinations using the tracked head's actual clearance.
- Show the authored entry camera before streaming, retain a scene cover until the first usable view, warm the renderer after the title paints, and defer physics until navigation needs it. Optional automatic detail adjustment preserves the author's saved performance target.
- Protect authoring during imports, Save As and closing. Media imports retain their original destination, canceled saves preserve edits, and rich-text Undo stays within its own story.
- Improve portable exports, HTML dependencies, RAD companions and filenames containing spaces, Unicode, hashes or percent signs. Keep the complete viewer, workers and physics resources local.
- Improve content focus, keyboard handling, scene audio, local HTTP compression and response validation.

The experimental source completed the full Windows CI suite before merge. The
VR walking fix was confirmed on Quest after identifying an older tour launcher
still serving the previous viewer. The additional Drone clearance behavior has
automated stereo/physics coverage and can be refined with subsequent hardware
feedback. See `EXPERIMENTAL_IMPROVEMENTS.md` for detailed verification evidence.
