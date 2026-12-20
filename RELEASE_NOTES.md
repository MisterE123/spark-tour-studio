# 1.30.3

- **Invisible wall hints** help visitors see why they have stopped in Walk or Free fly. A translucent honeycomb fades in across the collision surface while you hold a movement key or push a stick into a hidden barrier. It follows corners and clears as soon as you release or move away.
- Preview and new exports include the hint. Export an existing tour again to update its viewer. The same collision files still work.

# 1.30.2

- **Bubble tint and pulse glow** follow the tour glass, tour bubble defaults, scene overrides and individual bubble settings. Set each independently. Choose the glow color, strength and cycle in seconds. Visitors who prefer reduced motion see a steady halo.
- **Project colors** keeps your last 12 distinct choices alongside other colors in use. Reuse a color from the tour glass, bubbles, scene background or browser branding. The color history stays in the project.
- The hidden-tab recovery check waits for the graphics device to report its loss before timing the pause. It still verifies cleanup and the return to the same viewpoint.

# 1.30.1

- **Views and Scenes now share the same drag controls.** Both lists show a lifted card and a white insertion line, scroll near the edges and support touch and keyboard reordering. Press Escape to cancel. Dropping a view onto the starting view still offers Starting view, Second view or Cancel.
- **Glass styling** now follows the tour’s shade across the inspector and settings headers, the starting-view confirmation, menus, hints and camera controls. The headers stay in place while the content below them scrolls. Back and Forward restore your scroll position.
- Opening a new hint clears any tooltip left behind when a dialog closes.

# 1.30.0

- **Arrange views** in the Views browser using Tour order. Drag a row or use Alt + Up or Down. The starting view stays pinned. Drop another view on it to choose Starting view, Second view or Cancel. This keeps the walking start, links and visibility of each view intact.
- **Compact inspectors and settings** keep the existing Scene, Collision, View, Bubble and Asset panels. Hover or focus an icon for an explanation. Select a question mark to keep its hint open. Each view’s detail distance shows where its value comes from, with shortcuts to Scene and Performance.
- **Back and Forward** retrace editor selections, including jumps from bubbles to their destinations and from scene settings to walking starts. Use the arrows or Alt + Left and Right. This history is separate from Undo and Redo.
- **Camera controls** let you drag the compass to orbit, click an axis to align, or drag the pan and zoom tools. Middle drag orbits, Shift + middle drag pans and Ctrl + middle drag zooms. Camera and numeric drags continue across screen edges when pointer lock is available.
- **Drag numeric fields** horizontally to adjust values. Hold Shift for fine steps or Ctrl for larger ones. Click to type, press Escape to cancel a drag, or undo a project edit in one step.
- **Collision boxes** keep their resize handles at the centers of the faces as the camera moves. Use Move to translate the whole box, Rotate to turn it and the eye to hide or show the face handles. Dragging a face keeps the opposite wall fixed.

# 1.29.3

- **Place bubble on scene** now puts the bubble just in front of the first collision surface under the pointer. If the click misses collision, Studio uses the visible splats.
- Clicking empty space places the bubble 0.5 m from the camera in the clicked direction. The status bar tells you when this happens. Press Esc before clicking to cancel placement.

# 1.29.2

- Unlisted views now act as arrival points in Preview and exported tours. A door or stair link keeps visitors in Walk or Free fly when available, even if they previously selected Viewpoints. Visitors can look around immediately.
- Photospheres now turn around the world's vertical axis on rotated scans. Dragging sideways keeps the horizon level.

# 1.29.1

- The View inspector now uses calibrated meters for orbit radii, slider dimensions and positions, including new views and gizmo adjustments. Slider drag distances also follow the calibration.
- Existing views keep their placement. If you entered an orbit radius in an earlier version on a scaled scene, reopen the view and enter your intended radius in meters once.

# 1.29.0

Measure & Scale

- Click two points in the editor to measure a distance. Drag the same arrows and plane handles used for bubbles to refine either end, including in empty space.
- Copy measurements in metric or US units. Keep a reference from one scene and use it to scale another, or type a known length.
- Review the proposed scale before applying. The view stays framed and you can undo the change in one step. Rebuild generated collision after changing the scale.

# 1.28.0

Publishing to Cloudflare

- Issue #51. **Use your own address…** (Publish → Details) puts a tour at an address on a domain that Cloudflare manages in your account, for example tour.example.com. The tour keeps working at its free address while Cloudflare sets the new one up. **Change…** and **Remove…** do what they say; removing leaves Cloudflare's certificate for you to delete. Taking a tour down, putting it back online and deleting it handle the own address too. Your existing token works: no new permission is needed.
- Issue #51. **Change the name…** changes the name in the free address. Cloudflare cannot rename a site, so Studio publishes the tour again as a new site, moves your own address to it, and then asks whether to remove the old site or keep both. The old link stops working when the old site is removed, and files kept in Cloudflare's storage are sent again; the dialog says how much. A name change that did not finish is shown as unfinished, with the ways to finish or drop it.

VR

- Issue #50. Stereo preview pictures are captured with the visitor's eye distance at the scene's VR scale: a scene shown small now gets a card with depth, and a scene shown large gets less. Pictures already captured stay as they are; **Refresh starting screenshot** makes a correct one.

Viewer

- The viewer's start has one overall time limit. If its code never arrives, the visitor gets **Retry 3D viewer** after 45 seconds instead of "Preparing 3D viewer…" forever.

Upgrading a tour:

- Nothing to do. To move a tour to your own address, add the domain to Cloudflare first (its nameservers change at your registrar; check the existing records, including mail), then use **Use your own address…**.
- For a scene whose VR scale is not 1, click **Refresh starting screenshot** to get the corrected stereo picture.

Verification: Windows CI passes on the release code. The packaged editor was tested on Windows: the stereo depth at VR scales 1, 0.25 and 2.5 on a real scene; folder and GitHub publishing unchanged; the Cloudflare panel unchanged before connecting. On a real Cloudflare account the owner attached an own address to a published tour with a token made by 1.27.0 and opened the tour there.

Known problems:

- Tried only against a stand-in for Cloudflare, not a real account: **Change…** and **Remove…** of an own address, the messages for a domain that is not in the account or an address already in use, taking down and putting back a tour with an own address, and **Change the name…** from start to end.
- The stereo fix was measured on Windows but has not been seen on a headset.
- The old address does not forward to the new one after a name change.
- The other known problems of 1.27.0 remain.


# 1.27.0

Publishing

- Publish from the new **Publish** panel to **A folder on this computer**, **GitHub** or **Cloudflare**. A tour can use more than one place; each keeps its own setup. The panel says what it is doing while it works, shows the size of the tour, and lists what to look at before publishing. Later publishes send only what changed.
- **Cloudflare**: paste an API token once (kept encrypted on this computer) and Studio creates and updates the site. Files over 25 MB go to Cloudflare's storage for you. Studio never touches anything on the account it did not create.
- **GitHub** keeps every version and can serve the tour as a web page (off until you ask; private by default). Fixed: Studio not recognising a successful sign-in, reconnecting to a tour published by an older version, and recovering a tour from GitHub.
- **A folder on this computer** holds the complete tour and Launch Tour.exe, written once, straight from the project. Fixed: a retry into a folder a stopped publish had started.
- Before publishing, Studio warns about scenes without a picture and about anything visitors would find missing. Warnings never block publishing.
- **Tools → Tour history** is now only for saved versions of the project and its online backup.

Editor

- Issue #42. Manage scenes in the scene list: drag to reorder, or right-click a scene (or use its … button) to rename, set as start, duplicate, move, replace its files, show it in its folder or delete it. **Replace scene files…** replaces Replace scene splat everywhere.
- Issue #42. A new **Assets** tab lists every file the tour uses, including scene files, and every file added but not used yet, with where each is used. Replace a file everywhere, rename it, show it in its folder, remove it from the tour, or delete unused files to the Recycle Bin, so they stop taking space in the project and in what you publish.
- Issue #40. The start window lists recent projects, the window title shows the project's folder, and **Open project folder** opens it.
- Issue #39. Import PlayCanvas streamed SOG downloads (SOG metadata version 3) and scenes packed as a zip.
- Issue #41. The object inspector shows a still picture of the tour behind the object instead of black.
- Issue #43. A new scene's first view is placed from the scene's bounds.
- Issue #44. Scenes get a picture for the scene chooser, taken from the starting view; **Refresh starting screenshot** takes it again.
- Every wait in the editor shows a moving line or ring with words, never a bare "…". Glass scrollbars.
- **New project** turns on **Automatically adjust detail for smoother movement** in each performance preset. Existing tours keep their setting.

Viewer

- Issues #14 and #19. Choose scenes by picture from the scene name. Movement modes and views share the bottom row. On phones, touch the scene to lower the row; with the phone sideways the Scenes sheet scrolls to every scene.
- **Full screen** on the desktop tools, first in the phone's More sheet, on the welcome page, and with the F key.
- Fix a viewer that never started when a second window or tab opened the tour on Windows. The start is now bounded: WebGPU, then WebGL 2, then a message with **Retry 3D viewer**.
- Fix slow first views and scene changes on WebGL 2 (phones and browsers without WebGPU): a scene now shows as soon as its first detail is drawn instead of after all of it has arrived.
- If the browser loses its graphics device, the tour comes back to the same scene, mode and place by itself; after repeated losses it offers Retry.

VR

- Issue #21. Scene and saved-view cards on the VR home and in the wrist menu are stereo: Studio captures a left and a right picture with a headset's eye distance and the card works as a window onto the scene. A pair captured by an earlier test build is made again when its scene opens in Viewpoints or Free fly; until then visitors see the flat picture and Publish lists it.

Upgrading a tour:

- Tours do not change: the start scene, scene order and every file keep working. Studio may add names for added files to the tour file (`assetNames`); older Studio versions ignore them.
- Open **Publish** to finish or reconnect a tour you already published. Existing GitHub destinations and local website folders should be found again.
- Open each scene once and save, so it gets its picture and its stereo pair. For a scene that opens in Walk, click **Refresh starting screenshot**.
- Publish again from this version for visitors to get the viewer fixes.

Verification: Windows CI passes on the release commit's code. The packaged editor was tested on Windows with a desktop GPU on copies of a real seven-scene tour: publishing to a folder, to a disposable GitHub repository and to a real Cloudflare account; the Assets tab; stereo capture and old-pair handling; WebGL 2 forced on real hardware (scenes shown in 0.4–2.6 s); recovery from a lost graphics device on both renderers. The owner tested the final build on a Quest 3 (stereo cards on the home, wrist menu and saved views), on a Galaxy S22 (scene changes, full screen, sideways Scenes sheet) and with a forced graphics crash on the desktop.

Known problems:

- Issue #50. An aerial scene without Walk shows no depth in its stereo card.
- A scene that opens in Walk does not remake an old stereo pair by itself; Refresh starting screenshot does.
- Capturing a stereo pair takes about 8 seconds on a desktop GPU.
- After switching GitHub's web page back on, GitHub can show "not found" for up to about an hour.
- On computers without a graphics card, WebGL 2 is very slow with large scenes.
- Not in this release: your own domain on Cloudflare, and **Stop publishing here** for GitHub and for a folder.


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
