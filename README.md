# 3DGS Perspectives Studio

Windows authoring application with a shared Radix / Three.js web viewer. Scenes can use streamed SOGS or a single SOG file. Existing RAD projects open in Studio so authors can replace their scene assets with SOGS. Previously exported tours keep their bundled viewer. See the [Radix guide](RADIX_EXPERIMENT.md) for conversion options and format compatibility.

## Run

To develop locally, use Node.js 24 on Windows:

```powershell
npm ci
npm run bundle:sogs
npm run build
npm run launcher
npm run editor
```

On `main`, `npm run package` builds the Windows x64 portable Studio in `release/`, including the SOGS converter, local web runtime, and unsigned tour launcher. `npm run package:experimental` creates a separately labeled preview in `experimental-release/`. Packaging may download pinned build dependencies. The editor and launcher include the runtimes they need.

For web development, `npm run dev` serves the viewer. The desktop editor uses the production build; run `npm run build` before reopening it. `editor.html` in a regular browser explains how to launch the desktop application.

See [hosting and loading performance](HOSTING.md) for local gzip delivery, repeat-request validation, VPS configuration and separate splat/collision hosting.

## Author a tour

1. **File → New project**: choose an empty project directory, or **File → Open project** to reopen a project/export. Save, Preview and Export remain one-click actions.
2. Choose **New scene** at the foot of the tour browser, or **Add → New scene…**, and pick what the scene is made from: **A .sog file on this computer** for a compact scene in one archive, **A SOGS folder on this computer** for a folder with `meta.json` or `lod-meta.json`, **A PLY file to convert**, which queues conversions to either single-file SOG or streamed LoD, or **A scene on the web**, a `.sog` or SOGS `lod-meta.json` already hosted somewhere. For a scene on the web, Studio checks the address before adding it: that it is a complete `https://` address, that the server answers, that it lets Studio read the scene (CORS, `Access-Control-Allow-Origin`), and that the file is one the viewer renders. Nothing is copied into the project; the scene loads from its address. Addresses on this computer (`http://localhost`, `127.0.0.1`) are accepted for trying a scene out; visitors cannot load them. A single file includes every splat and texture in the initial load. Streamed LoD brings in nearby detail as visitors move and is usually a better fit for large properties and mobile devices. **Add → Hosted scene** accepts an HTTPS source.
3. Adjust scene orientation/scale under **Splat transform**. Tour coordinates use meters and Y-up. Set names, thumbnails, allowed modes and entry views. **Scene → Background** offers Solid color, Equirectangular panorama and Gaussian splat.
4. Drag to look, use Free fly with WASD/arrows and Space/E up or Shift/Q down to position the camera, then **Add → Capture viewpoint**. Select Views in the tour browser to choose a view. Its inspector lets you rename, reorder, duplicate, update or delete it. Thumbnails are captured with each saved camera view.
5. Set the scene transform, then use **Tools → Set up collision** to build collision for Walk and Free fly. See [collision generation](#collision-generation) for the area, detail and walking-start settings.
6. Use **Place bubble** or **Add → Information bubble**, then choose **Content** as its bubble type. The bubble label also supplies its popup title. Edit formatted text, headings, lists, quotes, images and links in the Bubble inspector. Rich text supports image URLs, file selection and drop. Separate image/link/embed blocks remain supported; custom HTML lives under Advanced content. Each new content bubble starts with its own content. Every file a tour uses (image blocks, link and embed blocks, the tour cover, the scene picture, backgrounds, sounds, branding images and bubble objects) is chosen with the same asset field: **Choose…** lists the project's files of that kind, adds new ones from this computer, or takes a web address, and a picture can be dropped on it. Dropped and added files are copied into the project and keep their original names. The name in a field opens the file in the Assets tab. Put custom pages and their dependencies in a dedicated folder: the importer includes the containing folder during export.
7. **Place bubble on scene** puts the bubble just in front of the first collision surface under the pointer. Where there is no collision hit, Studio uses the visible splats. A click in empty space puts the bubble 0.5 m from the camera along the clicked direction. Press Esc before clicking to cancel. After placement, use the gizmo or inspector to refine the position. Scene and View link bubbles take their labels from their destinations. You can copy existing content from the Bubble inspector.
8. Preview, validate under **Tools → Validate project**, save, then export to an empty folder outside the project.

The tour description on the landing page preserves line breaks and automatically makes HTTP, HTTPS and `www` addresses clickable. Links open in a separate tab, and long URLs wrap within the panel on desktop and mobile. The description remains plain text; pasted HTML is displayed literally.

**Tools → Tour settings → Branding** controls the exported tour's identity: author/organization name, website, logo, favicon and footer. Images accept a URL, file selection or drop; favicon imports also accept `.ico`. Advanced options set a separate browser title, search/link description, link-preview image, public website address and browser theme color. Leave optional fields empty to use the tour title, description and cover. Set the public address to the final tour URL (including its subdirectory) for absolute link-preview image URLs. Branding media is saved, relinked and exported with other tour assets; these application resources are independent of the splat CDN setting.

Website addresses accept bare domains such as `example.com` and use HTTPS automatically. Incomplete website/public-address drafts remain saveable and recoverable while editing; inline feedback and export validation identify addresses that need finishing. Drafts are never used as relative visitor links. The Studio application's own Chesapeake Perspectives icon is separate from the tour author's favicon.

The unobtrusive **“made with 3DGS Perspectives Studio”** credit links to [studio.chesapeakeperspectives.com](https://studio.chesapeakeperspectives.com/). Its checkbox starts checked as a request to support the studio; authors can uncheck it. There is no required studio logo or name in the visitor interface. Exported website metadata and local launcher screens use the author's branding too. Re-export existing sites to apply branding changes. Dependency licenses and notices remain included.

The studio's existing profile, saved-project identifiers and cache locations remain compatible with earlier Spark Tour Studio versions. The new application name does not move preferences or require project conversion.

Solid-color scene backgrounds have separate **Top hemisphere color** and **Bottom hemisphere color** pickers under Scene → Background. They blend softly at the world horizon and follow both WebXR eyes. Existing single-color scenes keep the same color in both halves; choose identical colors for a uniform background. The exported JSON retains `color` as the legacy fallback and optional `topColor` / `bottomColor` fields. No image asset or external dependency is required.

The tour browser has Scenes, Views, Bubbles and Assets tabs.

**Scenes.** The list is always in tour order, the order of the visitor's scene cards, splash screen and XR scene menu; each row shows its number, and the start scene a **Start** pill. Drag a scene to move it (on a touch screen, hold it for a moment first), or use Alt+↑/↓. Right-click a scene, press the Menu key or Shift+F10, or use its **…** button for **Rename** (also F2), **Set as start scene**, **Duplicate** (also Ctrl+D; the copy uses the same scene files), **Move up**, **Move down**, **Replace scene files…**, **Show in folder** and **Delete scene…** (also Delete). Deleting a scene says what goes with it (its views and bubbles, and bubbles in other scenes that lead to it); its files stay in the project under Assets › Not used, and Undo brings the scene back. A scene whose files cannot be found shows **Missing**, and its menu starts with **Find scene files…**. The Scene inspector's **Scene files** line names the scene's file, its kind, size and where it is, with **Replace scene files…**. Every change can be undone and keeps scene IDs and links intact.

**Assets.** Every picture, sound, video, object, page and background splat the tour uses, and files added but not yet used, grouped by kind, with where each is used. **All**, **Not used** and **Missing** narrow the list. Select an asset to see it in the Asset inspector, with every place it is used; select a place to go there. **Add files…** copies files into the project; they wait under Not used. An asset's menu offers **Replace…** (every place that uses it at once), **Rename** (the name in Studio; the file keeps its name), **Show in folder**, **Remove from tour…** for a file in use (the file stays in the project) and **Delete…** for a file no longer used, which moves it to the Recycle Bin. **Delete all not used…** clears the Not used list. Studio never deletes a file a tour uses, and a file only Undo can bring back is kept until the project closes. A file that is missing can be found again with **Find file…** without changing the tour.

**Edit → Duplicate selected** and **Delete selected** act on what is selected: a scene, view, bubble or collision shape, or, while the Assets tab is open, the selected asset (Delete selected is then Remove from tour… or Delete…; Duplicate selected is not offered for assets).

The Scene inspector includes collision generation and display controls. Finished canceled or failed import jobs offer both **Retry** and **Dismiss**; dismissing one keeps the other jobs intact.

Search, filter bubble types, or sort Views and Bubbles by Name, Distance or Created order. Distance uses world meters and pauses while the list is under the pointer or has keyboard focus. Selecting an object preserves the camera; Frame selected moves it explicitly. New bubbles become visible even when the previous search/filter would hide them. Opening a project resets the browser search.

The splash screen’s **Places & stories** directory searches scene names, listed viewpoints, bubble labels and generated content text. Select a result to load its scene and teleport to the view or a nearby clear position facing the bubble; information bubbles open their content. Visiting a link bubble takes you to the marker, and selecting the marker activates its link. Unlisted viewpoints stay out of direct view results while remaining valid entry points and bubble destinations. Walking visits require a nearby floor and capsule clearance. Scene switches reuse the same renderer and WebXR session. Loading displays the scene thumbnail (or tour cover) and a stage progress bar in the viewer and editor, with a matching in-world VR panel. The bar tracks scene preparation rather than all streamed LoD detail. New information bubbles start with empty text.

Changing the scene transform keeps the camera in place. Collision is disabled if the transform no longer matches the one recorded at generation. Search visits face the selected bubble; in XR the rig turns while preserving the physical head pose.

The splash cover fills the screen behind the glass title and search panels. The search directory opens with **Scenes** selected, showing the available scenes in authored order. Switch to All, Views or Bubbles to find other tour content. Its bounded, scrollable results area remains available over the cover on mobile. XR opens directly into the tour with its menu closed. Grip, the wrist hamburger, or the left controller Menu button (when supported) opens a smaller translucent panel. Generated bubble content includes every text/image block and rich-text image, in one continuously scrolling panel. Use the left thumbstick or hold the scroll buttons. Photos fit a larger reading surface without stretching; select a photo to inspect it larger and return to the same scroll position. Captions remain with their images. Missing images leave the card controls usable. Selecting an XR viewpoint clears old head-collision history, so a jump across a wall does not leave the headset dark. Physical head penetration still fades in Free fly and Walk. That check follows the actual stereo eye midpoint and physical tracked motion in the current navigation rig; controller movement cannot leave an old world-space path stuck over the view. Head clearance respects VR scale.

Drag either panel divider to resize it; the dividers also accept arrow keys. Hide/restore panels through View or their corner controls. Reset panel layout restores both panels. Layout and browser preferences stay on this computer and are not exported. Tour settings, performance presets and hosting choices live under Tools; scene properties stay in the inspector.

**Help** shows the installed version and includes **Distribution instructions** for Windows viewing, website hosting, separate CDN splat storage and local network/Quest sharing. Rich text offers Left, Center, Right and Justified paragraph/heading alignment, preserved in saved content, browser popups and exported pages. The locally bundled [Tiptap TextAlign extension](https://tiptap.dev/docs/editor/extensions/functionality/textalign) matches the existing MIT editor dependency version; XR keeps the structured text presentation.

Undo/redo covers tour edits. Autosave recovery is offered when reopening a project. Original assets are not deleted when removing scenes. **Tools → Validate project** checks scene links and files; missing files are counted in one line with **Show in Assets**, which opens the Assets tab on its Missing list, where **Find file…** relinks each one. `.sources.json` records authoring-only external file locations; it is not exported.

## Measure and scale a scene

In the editor, choose the ruler or **Tools → Measure & Scale**. Click both ends of a known span, such as a roof ridge. Select **Point A** or **Point B** and drag the axis arrows or plane handles to adjust the endpoint freely, even in gaps between splats. Press Escape during a drag to undo that movement. Check both endpoints from another angle. The straight-line distance is an estimate from the reconstruction. A coarse surface pick is marked as approximate.

- **Copy** copies the displayed length with units. **Use as reference** retains the unrounded length and source scene name until you replace or clear it, or quit Studio.
- To match a second scene, switch scenes, open the ruler, and measure the same span. Choose **Set scene scale** to use the reference. You can also type or paste a distance such as `12.5 m`, `40 ft` or `8′ 6″`. The unit menu converts measurements and valid targets.
- **Apply scale** changes only the foreground scene’s uniform scale. The editor camera follows to preserve framing. Undo and redo work in one step. Regenerate collision for the new transform before using Walk.
- **Measure again** clears the points. **Done** closes the ruler. Only the applied scale is saved or exported.

## Collision generation

Choose **Tools → Set up collision** to open the Collision tab. Collision uses one sparse voxel octree per scene. Studio builds it on the GPU (WebGPU) from the SOGS or SOG scene. Each generated scene saves `colliders/<id>/scene.voxel.json` and `colliders/<id>/scene.voxel.bin`. Keep the two files together.

The tab has three steps. **Area** defines the part visitors may enter: choose **Use the whole scene** for a box around everything, or draw boxes and balls. Shapes in **Walkable area** add space; shapes in **Left out** are ignored, and a left-out shape always wins over a walkable one, so shapes have no order. Include the ground, relevant obstacles and enough room above the ground. A selected box has a **Move** / **Rotate** switch for its handles in the scene, and its six face handles resize it one side at a time; **Exact numbers** gives its position, rotation and size. The plan at the top of the step shows the area from above, and **From above** moves the view there. The walking start is not set in this tab: it stays in Scene → Navigation & starts, and the tab warns when it lies outside the area. **Generate** builds the collision, and **Check** turns on **Show collision** and lets you **Walk from the walking start**. A status box at the top says whether collision is ready or has changed since it was generated.

- **Detail** sets voxel size. **Automatic** picks the finest of 5, 10, 20, 50 cm and 1 m that keeps the widest horizontal side within about 1,500 voxels. Automatic uses 1 m if none of those sizes fits the target. Finer grids can take longer to generate and use more data.
- **Scene type:** **Open** fills below the ground and blocks columns without ground. **Room** fills the exterior of a closed space. Include the room's walls, floor and ceiling.
- **Opacity threshold** controls how opaque the splats must be to count as solid.

Inspect the resulting size, time and warnings. Preview Walk and Free fly before publishing. Collision loads as a complete file pair independently of streamed splat detail.

**Older tours:** The voxel viewer ignores old `.collision.json` and `.glb` colliders. Generate collision again in each affected scene to restore Walk, then re-export the tour. If you change a scene's position, rotation or scale, generate collision again for the new transform.

## Tour history

Open **Tools → Tour history** to save named versions of this project. Studio detects installed Git 2.30 or newer; use **Choose git.exe…** if necessary. Git is optional and is not required by published tours or the Windows launcher. This release uses your installed Git rather than redistributing a Git runtime.

**Save version** saves current editor changes and creates a named commit. Ordinary Save and autosave remain independent. Local splat sources and their companion files, colliders, media and imported custom-page assets are copied into the project on the first version that uses them. Their project references stay stable; original source files are preserved. Remote assets remain URLs and their remote contents are not backed up. Git ignores machine-specific source mappings, recovery copies, logs, raw PLY/training inputs and executable/archive outputs.

Select a version to compare its tour data with the current working tour. **Restore…** saves current edits as a checkpoint, restores the chosen files, and creates a new restore commit without rewriting later history. Unrelated staged files are not included in editor-created tour commits. Refresh the panel after using an external Git client. Under Details you can change the **Name on versions** and **Turn off…** history, which hides the operations while retaining `.git` and existing commits on disk. Save As copies a regular project repository; copies of externally linked Git worktrees omit the `.git` pointer rather than linking the new folder back to the old checkout.

**Online backup of the project** keeps the editable project and its saved versions on GitHub, separately from the published tour. Sign in to GitHub in your browser (Studio never sees your password), then **Back up now**. If the project has no GitHub remote yet, Studio creates one after you choose the **Name on GitHub** and **Who can see it on GitHub** (private by default). If several remotes already exist, choose a backup destination first. Existing remotes are preserved. GitHub CLI 2.102.0 is bundled; Git itself remains an optional installed dependency. An existing CLI sign-in is recognized. Authentication uses the CLI's credential storage outside the project, never browser storage or tour configuration. GitHub HTTPS pushes use a per-command helper without changing global Git settings. Each tour's repository is separate from the application source repository.

Unsaved editor changes need a named project version before **Back up now** includes them. Version pushes audit reachable history for private files and credentials before any upload. Individual Git files above 100 MiB are blocked. Large pending uploads are split into approximately 256 MiB asset batches on a temporary upload branch. Retry resumes completed batches. After the assets arrive, Git builds an object bitmap and uploads the exact original saved commit, then removes the temporary branch. Existing authoring commits, working edits, staging and remote branches are preserved. The indexing step needs temporary disk space for a Git pack and may take time on large histories. No force push runs. [GitHub push and file limits](https://docs.github.com/en/repositories/creating-and-managing-repositories/repository-limits).

See [GitHub CLI authentication](https://cli.github.com/manual/gh_auth_login).

## Visitor introduction and glass appearance

New visitors see an optional guided introduction on the title screen. They can skip it, dismiss contextual movement hints, or reopen the tutorial and pictogram controls through Help. Guidance adapts to Viewpoints, Free fly, Walk and touch controls; ordinary exploration does not require completing a tutorial. The viewer remembers its introduction preference locally for each tour.

In **Tour settings → Interface glass**, use **Glass tint** to color the editor, exported viewer and XR panels. **Glass shade** controls darkness independently. Reset the tint to return to neutral glass. **Bubble pulse** sets the initial glow for bubbles only. Bubble translucency remains a separate setting.

## Navigation

- **Viewpoints:** saved photosphere, orbit or slider views. The visitor viewer does not load collision in this mode.
- **Free fly:** WASD or arrow keys move; Space/E rises and Shift/Q descends. A small sphere slides along walls, floors and ceilings when collision is available. There is no gravity. If a scene has no collider, Free fly is unrestricted. If a configured voxel pair fails to load, the viewer reports the failure and blocks movement. Choose **Mouse look** for captured aiming; Escape releases it.
- **Walk:** a capsule supports gravity, slopes, steps, crouching and jumping. Enter near a clear floor or use the authored walking start. Walk needs a valid voxel collider and a place with enough room to stand. The default step height is 0.3 m; the setting runs from 0.1 to 0.5 m. It controls automatic stepping, not jump height. See [navigation settings](NAVIGATION_SETTINGS.md).

In Preview and exported tours, a translucent honeycomb can reveal an invisible boundary in Walk or Free fly. It fades in along the collision surface while you hold a movement key or push a touch or headset stick into the boundary. Release the control or move away to clear it. The viewer samples nearby splats to avoid highlighting visible walls.

Click a reachable surface in Walk to follow a route with a visible guide. The viewer picks against collision and looks for standable floor cells with enough capsule clearance. It can take a detour but does not plan jumps. An invalid surface hit briefly shows a refusal marker. Manual movement or Escape cancels the route. On desktop and touch the view turns along the path until you look deliberately. A new destination restores automatic turning.

On Quest, hold a trigger to aim a curved teleport arc and release to move. In Walk, a valid landing needs a standable floor and clearance for both the capsule and the tracked head. In Free fly, the viewer finds a clear head position near the surface. Without collision, Free fly uses the visible splats. Green means the destination is valid; red means it is not. Triggers select bubbles and menu items without teleporting. Grip, the wrist hamburger, or the left controller Menu button (when exposed by the headset browser) opens or closes the tour menu. With hand tracking, pinch with your left hand over empty space, then drag the scene sideways. Drag right to look left, or left to look right; release to stop. Right-hand pinches still select or teleport. In Free fly, one stick moves and the other lifts or turns; in Walk, one moves and the other turns. The Options tab includes stick swap and turning settings.

Scene changes keep the same renderer and WebXR session.

## Publishing

Open **Publish** (or **Publish tour…**) to choose where the tour goes. You can use more than one place; each keeps its own setup.

| Destination | What it gives |
| --- | --- |
| **A folder on this computer** | The complete tour in a folder, with a launcher that runs it on any Windows PC without internet. Hand it over, or upload it to a host yourself. |
| **GitHub** | The tour's website is kept on GitHub with every version. Publishing sends only what changed. GitHub can also serve it as a web page. |
| **Cloudflare** | For large tours. The big scene files go to Cloudflare's storage and the tour to a Cloudflare web address. Studio sets both up and keeps them in step. Coming later. |

A folder on this computer can be a plain folder, updated in place on each publish, or a folder tracked by Git, which keeps a version you can put back. It cannot be inside the project folder, or the other way round. If the folder already has other files, choose an empty folder or the folder this tour was published to before. Studio can also download scene files the tour loads from the internet so the folder works offline. If writing stops part way through, publish again to finish it. The folder includes `Launch Tour.exe`.

GitHub starts private, with the web page off, until you ask. Sign in in your browser; Studio never sees your password. Choose the **Name on GitHub** and **Who can see it on GitHub**, then publish. **GitHub also serves it as a web page** is the switch that makes a visitor link; GitHub serves web pages up to 1 GB. The first publish sends everything; after that, only what changed. Stopping is safe: GitHub does not change until everything has been sent. You can connect a project to a tour already on GitHub, find or move the website folder on this computer, and put an earlier version back. Public repositories are visible to anyone; a web page from private files is open to anyone with the link, and GitHub offers that on some plans only — Studio asks GitHub when you publish.

The size of a publish is shown in the Publish panel. Scene files can be included with the tour or hosted somewhere else: under Publish → **Scene files**, give the address and check it. Each scene whose files Studio finds there is left out of every publish and loads from that address; every other scene is published with the tour. Files above GitHub's 100 MiB ordinary Git limit are noted. Destination preferences stay private and are not written into the published tour. Git metadata, the Windows launcher, recovery and authentication files are not sent to GitHub.

On Windows, run `Launch Tour.exe` in a folder published on this computer. It opens the default browser and a server-control tab. Use that tab's **Stop tour server** button or close the launcher console to shut down. The default viewer binds to loopback. To use a standalone Quest or another device, open the launcher control tab and choose **Share on this network**. Select the Wi-Fi/Ethernet address, then scan the QR code or enter the displayed HTTPS address. Sharing serves read-only tour assets on that interface, supports HTTP ranges, and can be stopped separately. No Internet service, Node installation or developer mode is needed for the network server. Windows Firewall may need to allow the launcher on your private network.

Local HTTPS sharing serves both voxel collision files along with the published tour.

For public viewing on your own host, upload the folder to an HTTPS static host. Subdirectory hosting is supported. Serve `.json` manifests as JSON, `.webp` textures as WebP, and `.sog` as a binary download. Preserve relative paths and configure CORS for any remote asset origins.

Edit `config/hosting.json` without rebuilding:

```json
{
  "assetBaseUrl": "https://cdn.example.com/my-tour/",
  "collisionBaseUrl": "https://collision.example.com/my-tour/",
  "sceneUrls": {
    "optional-scene-id": "https://other.example.com/interior/lod-meta.json"
  }
}
```

Asset base applies to relative splat sources. Per-scene overrides win; an absolute scene source remains absolute. Set the optional collisionBaseUrl separately; it resolves both files in each voxel collision pair. Media and application files use their own paths. Set the base to `./` for locally included splats.

A publish that did not finish can be run again into the same folder. A published folder can be reopened in the editor, including after moving it to another machine when all required assets are included.

## Local HTTPS sharing

The launcher generates and caches a per-tour self-signed certificate under `%LOCALAPPDATA%/Spark Tour Launcher`, outside the export. It does not install a root certificate or change the firewall. The first visit on another device shows a certificate warning: verify the address against the launcher, then continue to your local tour. Meta documents this local HTTPS workflow for Quest Browser: https://developers.meta.com/horizon/documentation/web/webxr-first-steps/. Certificate handling varies by browser/device; real Quest acceptance remains a manual check. If Wi-Fi guest isolation blocks access, use the same ordinary private network. Stop sharing from the control tab when finished. The exported site and its runtime remain local; remotely referenced splats still need their configured host.

## Content and WebXR

Generated pages are exported individually under `pages/`. Browser panels are sandboxed. Generated text and image blocks have a native in-world presentation in a continuously scrolling panel; long text is divided into contiguous bounded textures without changing its reading order. Links and unsupported custom/iframe content explain that they are available in browser view.

The development-only `prototype.html` evaluates `three-html-render` 0.1.2. Its rich HTML path is not enabled in the shipped viewer without real-headset validation. A custom page may request navigation via:

```js
parent.postMessage({type: 'spark-tour-action', action: 'scene', sceneId: 'destination-id'}, '*');
parent.postMessage({type: 'spark-tour-action', action: 'viewpoint', viewpointId: 'view-id'}, '*');
parent.postMessage({type: 'spark-tour-action', action: 'close'}, '*');
```

The receiver accepts messages only from the currently displayed sandboxed iframe and validates destination IDs. It never grants that frame filesystem or Electron privileges. Custom pages run with an opaque origin; scripts needing origin storage may require adaptation.

## Validation

```powershell
npm run bundle:sogs
npm test
npx playwright install chromium --no-shell
$env:SPARK_TEST_BROWSER_CHANNEL = 'chromium'
node scripts/radix-backend-check.mjs
```

The strict renderer smoke test uses Playwright-pinned Chromium, with actual software WebGPU and WebGL checks. Electron smoke tests use a hidden window, native-dialog test doubles, temporary project/export folders, and blocked external browser requests. Test real captures separately on your target hardware.

See the [Radix experiment guide](RADIX_EXPERIMENT.md) for the renderer smoke command and hardware retest instructions. Builds are unsigned development distributions.

### RAD compatibility

Existing RAD scenes remain in project data. Open a copy of the tour and use **Replace scene files…** (in the scene's menu, the Scene inspector or the Tools menu) to migrate each scene to the equivalent SOGS source. Use the source PLY in the same coordinate system if you need to regenerate the splats.

## Import a PLY

Choose **New scene → A PLY file to convert**, set processing mode, LoD reduction and the maximum spherical-harmonics degree, then select **Choose PLY & queue**. Automatic processing prefers GPU and can fall back to CPU. Adaptive reduction preserves more detail where possible and uniform reduction prioritizes conversion time. Degree 3 retains available view-dependent color coefficients and lower limits reduce output size.

The Radix viewer and its required runtime code are bundled locally in editor previews and exported websites.

The editor bundles PlayCanvas splat-transform and its pinned GPU and CPU dependencies. Conversion runs in a separate process, reports progress and validates the streamed SOGS output before adding the scene. You can cancel from the Import queue. Source PLY files remain intact.

Converted assets travel through Save As and export with the project. Save the project after importing. Large PLY files can require substantial memory and conversion time. Generate collision geometry separately.

To update an existing scan, select its scene and choose **Replace scene files…**. Use a SOGS source or convert a PLY with the same coordinate system. The old source remains active until replacement succeeds. Successful replacement preserves the scene ID, views, stories, links, alignment, audio and colliders.

Developer rebuild uses `npm run bundle:sogs` to fetch and verify pinned converter dependencies. `npm run package:experimental` handles this automatically.

Importer verification uses `node scripts/sogs-conversion-check.mjs` and `node scripts/radix-authoring-check.mjs`. Set `SPARK_RADIX_EDITOR_EXE` to the packaged `experimental-release/win-unpacked/3DGS Perspectives Studio.exe` to check native import and export against the packaged editor.

## Viewpoints and audio (v1.4)

Viewpoints are selected from the view list, without bubbles in the scene. Selection flies smoothly to the saved camera position. An optional description appears below the view; in VR, select a long description to read it in a scrolling panel. Physical head tracking remains active. VR Options also offers a fade transition.

Scene audio continues across viewpoint changes. A viewpoint can play its own separate audio track when selected. Both offer a file chooser or URL, loop switch and volume control. Local audio travels with the exported tour. Playback starts after entering the tour; Mute audio affects both tracks. Changing scenes stops the previous scene and viewpoint audio.

Bubble captions keep a consistent screen size. The editor's X button offers Save and close, Close without saving, or Cancel when changes are pending.

Desktop navigation: left-drag looks around; right-drag pans in the camera plane; the wheel moves forward/back. WASD and arrow keys move relative to the actual view, including after selecting a rotated viewpoint. Desktop Free Fly follows the camera pitch; Space/E moves up and Shift/Q moves down. Walk stays level and obeys collision geometry. Editor placement allows free translation even when preview navigation is Viewpoints; the visitor Viewpoints mode retains its fixed-position behavior. Right-click never opens the canvas browser menu or activates a bubble or walking destination.


## Performance presets (v1.5)

Open **Tools → Performance presets**. Every adjustment becomes part of the tour immediately and is included in export; use the normal project **Save** to retain it after reopening. Selecting or importing a preset sets the tour's starting profile. Controls participate in undo/redo and recoverable autosave. Name the result and choose **Save preset** or **Save as new preset** to keep a reusable snapshot. Import/export buttons exchange standalone JSON preset files between projects.

The selected preset, unfinished name and adjustments survive closing settings and switching tabs. Custom adjustments are saved independently of named presets, so current adjustments can be used without creating another preset. Selecting a stored preset replaces custom adjustments with its stored values. Project Save, Save As, and autosave recovery retain all performance controls.

Viewer Settings includes all saved presets and Advanced performance controls. Visitor changes last across scene transitions without rewriting the project. Resolution cap applies to desktop rendering; XR foveation is a headset/browser hint. The preset controls do not change source splats, and rendered splat targets are not hard memory limits.

Performance controls wait for the tour configuration and follow the active renderer settings, including changes made through VR controls. Opening Settings during a slow network load preserves the saved precision profile when tuning another control. Loopback viewing and local HTTPS sharing use the same authored settings.

Radix scene and viewpoint performance settings use the `performance.radix` namespace. Projects retain compatibility settings for the earlier renderer in their saved data.

See [the versioned preset specification](specs/performance/README.md), [JSON Schema](specs/performance/preset.schema.json), and [complete example](specs/performance/balanced.performance.json). Export includes copies of each named preset, the active tour settings at `performance/active/preset.performance.json`, and the specification. The viewer uses the settings saved in `config/tour.json`. Runtime code, WASM and workers remain bundled locally.

## Scene import queue

**A SOGS folder on this computer** and **A PLY file to convert** in the New scene chooser accept multiple files. SOGS imports validate the manifest and companion textures. PLY conversion settings are kept with each batch and imports run serially to limit memory use.

For a large streamed PLY scene, select **Add headset overview** to give the viewer lower-cost tiers for VR. The converter keeps your finer tiers and can add 210,000- and 90,000-splat tiers. Each new tier reduces the splat count by at least 25%. A single free slot goes to the 90,000-splat tier when it qualifies. Choose six or fewer reduced LoD levels to leave room for an overview. Each added tier takes extra conversion time.

Open **Import queue** in the sidebar to see progress, cancel individual jobs, retry failures or clear finished jobs. **Pause after current** lets the active import finish before stopping; you can add more files while paused or running. Failed jobs do not block later imports. Editing and Save remain available during imports; switching projects, Save as, export and collision generation wait until pending imports finish or are cancelled. Completed scenes use the normal project save and autosave workflow. The pending queue is session-only and is cancelled when the editor closes; it does not resume after restart.

## Walk and mobile navigation

In Walk, hold Shift or Q to crouch. The desktop eye lowers and the capsule shrinks. Releasing the keys stands you up only if there is room. Space or E jumps from the ground. Holding the key does not repeat the jump. Free fly has no gravity. Physical head penetration fades the view in XR when voxel collision is available.

The editor’s Scene → Navigation settings include **Walking view height**, a 1–2.4 m eye-height slider saved per scene in the tour. Preview and the exported viewer use that authored height. Existing scenes default to 1.7 m. Crouch lowers it; headset height remains physically tracked in VR. There is no height control over the viewport or in visitor settings.


Viewing settings include **Mobile controls**: Automatic detects touch-capable devices, Always show forces controls on, and Hide turns them off. This preference is stored locally on the device. Walk provides a movement pad, hold-to-crouch and jump buttons; Free Fly adds hold-to-rise/lower buttons. Drag the scene to look. Desktop-editor Preview offers the same override in its toolbar.

## Viewpoint camera styles

Viewpoints can be Photosphere, Orbit or Slider. Existing tours retain photosphere behavior. Selecting a viewpoint flies the shared camera smoothly to its entry pose. Dragging during a flight steers its destination while retaining the chosen geometry.

- **Photosphere:** drag to look around from a fixed point.
- **Orbit:** drag around a center at a fixed radius. Both mouse buttons and touch follow the same orbit. Its axis follows the tour’s vertical direction, independent of the splat’s source rotation. Optional horizontal/vertical angle limits are in degrees; positive elevation stays above the orbit center. Animation and editor handles use the same axis and limits.
- **Slider:** drag across an oriented plane while retaining the authored look direction. Optional width/height limit the plane; without limits, visitor dragging is unbounded.

In the editor’s Views panel, the selected view has a movement gizmo. **Move geometry** selects its position, orbit center or slider origin; **Frame geometry** brings the handles into view. Drag the axes to move the whole geometry, or select a blue handle to adjust orbit radius, angle limits or slider size. **Place geometry on scene** places the viewpoint position, orbit center or slider origin on the clicked splat surface. Moving an orbit or slider also moves its saved starting camera by the same amount. **Move plane / Rotate plane** selects the slider’s origin handle and transform tool. **Update from camera** updates both the camera pose and its controlling geometry, keeping the existing type and options. Use Preview to try the visitor controls. The View inspector shows positions along the scene axes and dimensions in calibrated meters. Set **Orbit radius** to 1 to put the camera 1 meter from its center. Geometry stays attached to the scene, so rescaling it changes the measured dimensions. The orbit’s vertical axis stays aligned with the tour. Placement and gizmo edits support undo/redo.

In the Collision tab, a selected box shows six square face handles in **Move** and **Rotate**. Select a face handle and drag its single axis to move that wall while the opposite wall stays fixed. This also works for rotated boxes. The ordinary scale gizmo remains available for resizing the whole shape.

**Auto-animate until the visitor takes control** enables slow panorama rotation, orbit movement or looping plane movement. Speed is adjustable. Bounds remain enforced. Dragging or movement input stops animation until that viewpoint is selected again; opening immersive menus pauses motion. Physical XR head tracking is retained.

Scene thumbnails default to their starting viewpoint screenshot. The editor captures screenshots when a view settles, without authoring handles or collider wireframes. Selecting a new starting view uses its saved screenshot; missing starting screenshots are captured while its scene is loaded. In Scene thumbnail, choose **Custom image** to retain URL, file-open or drag-and-drop images. **Refresh starting screenshot** regenerates the automatic thumbnail. Screenshots are stored in viewpoint data, so exported/reopened tours retain them. Automatic thumbnail generation does not add undo steps.

## Local crash diagnostics

The Windows editor saves native crash dumps and renderer/GPU failure details beneath `%APPDATA%\spark-tour-studio\diagnostics`. Reports stay on this computer and are never uploaded. If the application crashes, keep this folder with the version and the action that triggered it for diagnosis. Native dumps may contain application memory.

## Scene backgrounds

Each scene can choose a solid hex color, a 360° equirectangular image, or a second streamable SOGS splat. Older scenes keep the existing dark backdrop. Panorama images support drag/drop, the file chooser and URLs; use a 2:1 JPEG, PNG, WebP or other supported image and adjust its rotation in degrees. Background splats have independent world-space position, rotation and scale, and no collision geometry. The same renderer and XR session display the foreground and background. Both splats share the performance preset’s streaming budget. Rotation/alignment changes reuse the loaded background assets.

The optional scene `background` field has one of these forms:

```json
{ "type": "solid", "color": "#264b73" }
{ "type": "panorama", "source": "media/sky.jpg", "yawDegrees": 0 }
{ "type": "splat", "source": "splats/sky/lod-meta.json", "transform": { "position": [0, 0, 0], "rotation": [0, 0, 0], "scale": 1 } }
```

Transforms use meters and radians, with Y-up. Panorama images resolve relative to the site; background SOGS paths use `assetBaseUrl` just like scene splats, and absolute HTTPS URLs override that base. A folder that includes the scene files also includes background assets and required manifests and textures. When scene files are hosted somewhere else, CDN references are preserved and that same choice applies to background splats.

## Changing navigation modes

Free fly keeps your position and facing when clear, or looks for a nearby clear camera position. Walk looks for supported ground with capsule clearance near you, then tries the authored walking start. If neither works, stay in the previous usable mode. Viewpoints returns to the last valid view visited in this scene, or its entry or first view.

Editor Preview/Edit keeps the camera pose. If the author has moved away from a viewpoint’s geometry, entering Preview keeps the new vantage point; select a saved viewpoint explicitly to use its authored navigation geometry. Initial scene loads still position the camera at the scene’s starting view. Thumbnail refresh is an explicit action and may move the camera to that starting view. Content bubbles use an info icon, scene links use an outgoing photograph icon, and viewpoint links use stacked location frames. Glass uses a subtle neutral dark shade while keeping background colors visible.


### Scene navigation and unlisted views

Changing scenes retains the current movement mode when it is enabled and usable in the destination. Otherwise it uses Viewpoints when enabled, then another usable mode. Walk arrivals use the designated walking start; a scene bubble with an explicit destination viewpoint instead finds standing clearance near that viewpoint. Failed loads and retries retain the selected mode. Scene changes retain the existing renderer and XR session.

In Views, uncheck **Listed in visitor views** to make an arrival point for a doorway, stair or other link. Use **Change scene** and select it as the destination viewpoint, or use **Go to viewpoint** within the scene. The saved position and direction place the visitor. Preview and exported tours skip the view's animation, camera constraints, description, audio and per-view overrides. The view stays editable in Studio and out of the visitor's view lists.

At an unlisted destination the visitor keeps Walk or Free fly when possible. From Viewpoints, Studio tries Walk near the destination, then Free fly. If only Viewpoints is usable, visitors can look around from the arrival point. Switching back to Viewpoints recalls a listed view. Older projects without a `listed` field keep their views listed. Unlisting a view does not remove its data from the export.


## License and automatic builds

3DGS Perspectives Studio's original code is MIT-licensed; see [LICENSE](LICENSE). Bundled dependencies retain their respective terms and notices in [THIRD_PARTY.md](THIRD_PARTY.md) and the exported `licenses/` directory. Tour authors retain responsibility for their own scan and media rights.

The Windows build on `main` verifies the Radix renderer, SOGS conversion, and the packaged editor and viewer. The experimental branch runs the same Radix checks for its separately labeled build. Ordinary pushes to `Experiemental-Radix-SOGS` run the full checks, upload the verified ZIP, and publish a separate experimental prerelease. The ZIP contains the portable editor, tour launcher, web runtime template, notices, and SHA-256 checksums. The web runtime template needs authored content exported from the editor.

To run the full branch workflow and upload the candidate ZIP without publishing a GitHub Release, include `[test candidate]` in the tip commit message. You can also run the workflow on `Experiemental-Radix-SOGS` with **Publish a prerelease after the full checks pass** left unchecked. The experimental workflow uses `radix-sogs-experiment-*` tags for publication. Stable `vX.Y.Z` tags belong to the stable workflow on `main`.

The executables are unsigned. Test the candidate on a physical Quest and the target laptop before publishing. Keep build outputs, credentials, local tour data and caches out of Git.

## Bubble appearance and mouse capture

Tint and pulse each follow the most specific setting. Start in **Tour settings → Interface glass**. Override either setting in **Tour settings → Bubble defaults**, **Scene → Bubble overrides**, or **Bubble → Appearance & position**. For example, give a scene blue bubbles and turn on a gold glow for just the exit. Select **Use scene** to restore the inherited tint. For glow, choose the inherited option to follow future changes or **Off** to keep this bubble still.

Choose **On** to adjust glow color, strength and seconds per cycle. **Auto** follows the bubble tint and uses white for very dark glass. Visitors who prefer reduced motion see a steady halo. The glow fades with the bubble and leaves its click area unchanged.

Choose a swatch or type a three- or six-digit hex color and press Enter. **Project colors** shows the last 12 distinct choices and other colors in use across bubbles, glass, backgrounds and browser branding. The recent list stays in the working project.

Tour settings include Bubble translucency (0% opaque to 100% clear), Global bubble size (0.5–3× the default footprint), and Bubble fade distance in meters. Disable Fade distant bubbles to keep them visible at any distance. Each scene can inherit these defaults or override them. Settings apply to content, scene-link and viewpoint-link bubbles in desktop, mobile and WebXR viewing.

Each bubble has a Size slider. 0 uses the global size; 1 doubles it; 2 triples it, up to 4 (five times global). Existing projects retain their original appearance. These optional preferences are saved in `bubbles: {translucency, size, distanceFade}` on the project and `size` on each hotspot; they survive save, reopening and export.

Walking builds up speed gradually, brakes when input stops, and slows before path destinations. Click-to-walk makes a finer local route check for narrow passages when the ordinary route fails; the space must still fit the standing walking capsule. Keyboard, touch, controller and path movement share this behavior; jumping and gravity retain their physical movement. Walk paths smoothly steer the desktop/phone view toward travel while retaining the current pitch. WebXR paths leave headset facing under the visitor's control. In Free fly and Walk visitor modes, choose **Mouse look** to capture the mouse, then move it to look without holding a button. Ordinary scene clicks never capture the cursor. A small center dot aims bubble selection and walking clicks; a visible state explains how to release the mouse. Escape releases it and stops a path; opening content or settings releases capture. Right-drag still pans. Editor placement/gizmos and touch gestures keep their ordinary pointer controls.

The supplied Google Material Symbols SVG paths are bundled locally (no font-service requests), with Apache-2.0 license and attribution in `licenses/` and `THIRD_PARTY.md`. The info, viewpoint and scene-link symbols have distinct shapes.

Legacy content bubbles with empty references reconnect to their stable content ID or a unique unused content title when opened, recovered or exported. An empty bubble gets its own empty content page automatically; authors do not need to manage page links. Explicit broken scene/viewpoint destinations still need correction. Export includes only content used by bubbles, so unused legacy content does not block delivery; the working project retains it for the existing-content copy tool. Local link/embed files and imported HTML assets are included. Starting-view thumbnails ignore unused custom-image references, and validation/export resolve splat delivery settings consistently with the viewer.

## Bubble visibility and rich content (v1.10)

Tour settings separate glass translucency, whole-bubble distance fade, size and optional occlusion culling. At 0% translucency the bubble interior is opaque. Distance fade affects the icon, rim, glass and label together. Tour defaults specify the disappearance distance in meters or disable fading; each scene can inherit it, multiply it, set its own distance, or disable fading. Existing strength-based settings keep their original behavior until edited. Below 5% visibility a bubble no longer intercepts mouse, touch or XR rays. Selected editor bubbles remain visible for placement.

**Hide obscured bubbles** is optional and defaults on. It uses a loaded collider and the renderer’s currently available streamed splats to check line of sight, with bounded work per frame and a surface tolerance. No extra splat scenes or files are loaded. Visibility can lag by a fraction of a second and reflects available LoD; thin surfaces or incomplete scans can affect results. Disable it in Tour settings independently of distance fade.

Formatted text is stored as versioned rich JSON on text blocks; the plain text is retained for compatibility. Existing plain text, image/link/embed blocks and HTML pages remain readable. Popups and individual exported pages share the same safe renderer. Generated XR panels preserve readable headings/list text, images and links through native panels. The editor's rich-text libraries are bundled locally and excluded from the exported visitor runtime. Google icons are bundled SVG paths, including the chosen viewpoint and equirectangular panorama icons; no icon font is fetched.



## Authored speeds, VR size and viewpoint history

In **Tour settings → Movement defaults**, choose the global base speed. **Scene → Navigation & starts** adds the scene speed factor and VR scale. **View → VR scale** adds the viewpoint's VR factor. Movement is base × scene × visitor multiplier; the exported viewing settings and VR Options show a visitor multiplier. VR size combines scene × viewpoint factors and applies only in WebXR, without changing scene/collider transforms.

In **View → Extended description**, enable the history side panel and use the bubble-style rich-text editor, including imported or URL images. Add related-scene buttons below it, optionally choosing an unlisted entry viewpoint. Preview and exported tours show the same closable glass side panel; VR uses native scrolling content and controller-selectable scene buttons. The existing short description remains available below the view. See [navigation settings format](NAVIGATION_SETTINGS.md) for defaults and JSON fields.

### Mixed-scale tours and compact viewing

Set common values in Tour settings → Movement defaults and Bubble defaults. Scenes inherit walking height/step height unless explicitly overridden; scene speed remains a multiplier. In Scene → Bubble overrides, choose tour distance, a multiplier (for example 40× for an aerial overview), a scene distance in meters, or no distance fade. Size, translucency and occlusion can also vary per scene. Effective values appear beside the controls; old settings retain their behavior until edited.

Open the scene name at the top left to choose a scene by its picture. On a phone, More opens Home, Help, Settings and Enter VR when available. The bottom row holds movement modes and views. Touch the scene or a movement pad to lower the row. Tap the handle to bring it back. Each scene opens with the row up. Immersive VR never auto-animates authored viewpoints: the left stick moves along the authored geometry and the right stick turns around the tracked head. Walk/Free fly retain trigger teleportation; viewpoint triggers select content without starting ground navigation.

In the visitor viewer, Viewpoints does not request collision data. Walk and Free fly load the complete voxel pair when needed. A missing or invalid pair cannot enable Walk.
