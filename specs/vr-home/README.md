# VR home, stereo scene cards and a loading screen that stays with the visitor

Status: design, December 3, 2026. Nothing here is implemented and nothing here
has been tried in a headset. Issues #20 (VR home environment), #21 (stereo
preview cards) and #22 (loading screens left behind in the world). The build
plan is `plan.md`. The mockup is `mockup.html`; it opens offline.

- `current/code-map.md`: how VR works today, read from the code at `main`
  4ce1b2b (version 1.26.0), with identifiers.
- `shots/`: pictures of the mockup, made by `shots/render.mjs`, which also
  walks the mockup's flow with real pointer events.

All sizes are in the visitor's own metres (multiply by `xrUnit` in code) and in
degrees of their view. Text sizes are the font's em height in milliradians:
1 mrad is 1 mm seen from 1 m. On a Quest 3, taken here as about 25 pixels per
degree in the middle of the view, 1 mrad is about 1.4 pixels.

## Summary

Today a headset visitor has to load a scene in the flat page before Enter VR
is offered, changes scenes in a void with a loading panel that can be left
somewhere behind them, and cannot do anything while a scene loads.

The design:

1. **Enter VR on the welcome screen.** It starts a session without loading a
   scene. The visitor stands in the tour's **home**.
2. **Home is a place with one panel.** The place is a soft gradient with a
   floor mark by default, or the author's 360° photo, or a small splat. The
   panel, 1.6 m away, carries the tour's title, Enter tour, the scenes as
   cards, Settings, Help and Exit VR.
3. **One setting for the author**: Tour settings → VR home, which is the
   Background editor the Studio already has (solid colours, panorama, splat).
4. **Scene cards** are 0.39 m wide (14°), three to a row, six to a page. A
   card shows a **stereo preview** when the scene has one: one side-by-side
   image, each eye given its half. The Studio captures it together with the
   starting view's thumbnail.
5. **One waiting place for every scene change**: the plain gradient, with a
   loading card that is anchored to the visitor's room, not to the tour's
   world, so nothing the tour does to their position can leave it behind. It
   turns to stay in front when they turn away. It has Cancel.
6. **A failure card** in the same place: Try again, Back to home.
7. **Home from a scene** stays in VR.

Stored tours need no change. Two optional fields are added.

![Home, gradient, six scenes](shots/home-gradient-6.jpg)

## 1. What exists today

Checked in the code; details and call orders are in `current/code-map.md`.

### Entering VR

| Fact | Where |
| --- | --- |
| Enter VR is offered only after a scene load has begun: both buttons are in the `started` branch of `Viewer` | `src/viewer.tsx`: `IconButton label="Enter VR"` in `.viewer-tools`, `onXR` of `MobileTourControls` |
| Whether it is offered at all: `isSessionSupported('immersive-vr')` | `useImmersiveVR` → `supportsVR` |
| The session: `requiredFeatures ['webgpu','local-floor']` on the WebGPU backend, only optional features on WebGL2; `hand-tracking` optional in both | `enterXR` in `src/runtime.ts` |
| Which renderer a headset gets: on a browser that reports immersive VR and has no `XRGPUBinding`, `auto` becomes `webgpu-gl` (three's WebGPU renderer over WebGL2), with multiview asked for. Three then draws both eyes in one pass with `OVR_multiview2` when the browser has the WebXR layers binding and the extension. This is the expected path on a Quest; not confirmed on one | `createRadixBackend` in `src/rendering/radix/index.ts` (`multiview: options.multiview ?? true`); `XRManager` `_useMultiview` in three 0.186.1 |
| `enterXR` does not need a scene. With none it would show the clear colour and a grid | `enterXR`, `empty-grid` |
| The session survives scene changes: nothing in `selectScene`, `clearScene` or `unload` ends it | `exitXR` is the only caller of `session.end()` outside error paths |
| A VR start error is shown only when `started` | the `.status.error` alert in `viewer.tsx` |
| At the 2D home screen the frame loop draws nothing; in a session it always draws | `frame`: `homeVisible && !isPresenting` |

### The 2D home screen

Title, description, brand (`TourIdentity`), cover as backdrop, a "Start
exploring" scene menu, **Enter tour** (`begin`), Settings, "Show me around",
Controls help, the footer (`TourFooter`), and the directory
(`src/tour-directory.tsx`): search box, filters All / Scenes / Views /
Bubbles, results that call `visit`. The tour's own look is `project.title`,
`description`, `cover`, `appearance.glassShade` and `branding`
(`shared/branding.mjs`); there are no tour colours apart from
`branding.themeColor`, which only sets the browser's theme colour.

### The VR interface

- Panels are 2D canvases on textured planes in the `overlay` scene, without
  depth test (`src/wrist-panel.ts`, `src/wrist-dock.ts`, `src/spatial-ui.ts`,
  `src/xr-content.ts`). A control is a mesh with `userData.action`; `hitUI`
  raycasts, `highlight` tints, a trigger press and release on the same mesh
  fires it. Hands use the same path: the ray is the hand's target ray, a pinch
  is `selectstart`.
- The wrist dock is always shown in a scene: modes, two saved views, a menu
  button. The wrist menu has Scenes (a 2 × 2 gallery per page), Settings, Tour
  help and Home, and "Exit VR" in its footer. It is 0.33 m wide on the left
  controller, or 1.09 m wide and 1.75 m ahead when both controllers are not
  tracked (hands, one controller).
- Its text is 21 to 34 mrad on the hand and 18 to 29 mrad in the far
  placement (table in `current/code-map.md`).
- **Home** in the wrist menu goes to the VR home at once, asks nothing and keeps
  the session (issue #29; it used to ask "Return home?" and end the session).
  The scene is unloaded, so the home has none of its collision, bubbles or
  teleport.

### Loading in VR (#22)

`positionHud` places the loading panel once, when it appears, 1.75 m in front
of the head **in world coordinates**, and returns early on every later call
(`if (!reposition && !changed) return`). `selectScene` shows the panel
(`progress('Reading scene…')`) and, in the same tick, moves the visitor to the
new scene's entry view (`this.jump(viewpoint || s.entry, false, true, true)`).
The panel stays at the old place. It is also not re-placed when the visitor
walks or turns during a long load.

While it is up the wrist dock is hidden and `toggleMenu` returns, so the
visitor has no control at all, including no way out. Around them is the
`#0b151d` clear colour with the new scene's first splats appearing. Each
progress message rebuilds the whole panel, cover image included.

A failure opens the wrist menu with the raw error text and "Retry scene".

### Backgrounds

`BackgroundSchema` in `shared/project.mjs` already has exactly the three kinds
#20 asks for, per scene: `solid` with optional `topColor` and `bottomColor`
(a hemisphere blend, `BackgroundLayer.solid`), `panorama` (an equirectangular
image as `scene.background`, one image for both eyes), and `splat` (a second
splat asset). `BackgroundEditor` (`src/background-editor.tsx`) edits all
three. The cheapest splat the viewer can show is a single `.sog` file, as
object bubbles use: downloaded and decoded whole before anything appears.

### Scene previews

A view's thumbnail is a 320 × 180 JPEG data URL inside `tour.json`
(`viewpoint.thumbnail`), captured by `thumbnail()` 1.1 s after the editor
arrives at a view that has none. A scene's preview is its entry view's
thumbnail, or a custom image file (`scene.thumbnail`, `thumbnailMode`), chosen
in Scene → Scene thumbnail (`sceneThumbnail` in `shared/viewpoints.mjs`).
There is no stereo anything, and the Studio's renderer process has no way to
write a generated image into the project folder.

### Performance

A frame has 13.9 ms at 72 Hz and 11.1 ms at 90 Hz. The repository's own
headset measurements (`RADIX_VR_RENDERER_REVIEW.md`) on a real scan at full
eye resolution: 90,342 splats drew at 27.6 fresh frames a second, 210,101 at
21.9, 699,814 at 12.9; with the splat renderer hidden the same session
reached 85. The first stereo draw of splats stalls for a large part of a
second. A scene's first view takes many seconds on a slow connection
(`scripts/slow-host-check.mjs` measures it; not run for this document). The
detail tuner and the refresh-rate controller work inside scenes.

### What is wrong or missing

| # | Problem | In the code |
| --- | --- | --- |
| 1 | No VR without loading a scene in the flat page first | Enter VR only under `started` |
| 2 | Nothing to stand in before a scene | no tour-level background; `empty-grid` |
| 3 | The loading panel is left behind | `positionHud` early return; `hud` is in world space; `jump` in `selectScene` |
| 4 | No control while loading, not even Exit VR | `toggleMenu`, `positionWristDock` check `loading` |
| 5 | A void between scenes, with half-arrived splats | `clearScene` → `BackgroundLayer.clear`; mesh attached before ready |
| 6 | The loading panel is rebuilt on every progress message | `setLoading` → `refreshHud` releases and recreates; `imagePanel` reloads the cover |
| 7 | Failure shows the raw error in a menu that opens by itself | `report(..., true)` → `menuOpen = true` |
| 8 | Home leaves VR | `exit(home)` → `exitXR` then `onWristHome` |
| 9 | Scene cards in VR are small and flat | wrist gallery card 0.15 m; `thumbnail()` is one eye |
| 10 | A VR start error at the welcome screen would not be shown | alert only when `started` |
| 11 | Previews are 320 px wide and live inside `tour.json` | `thumbnail()`, `viewpoint.thumbnail` |
| 12 | A splat that holds a headset's frame rate has not been shown to exist in this viewer | the measurements above |

## 2. Principles

1. **Nothing moves the visitor.** At home there is no walking, flying or
   teleport. Panels move; the world does not. The one moment the tour must
   put the visitor somewhere else, the start of a scene, happens while they
   can see only a gradient that looks the same from every place and heading.
2. **Read without effort.** Text that must be read, body text included, is at
   least 20 mrad (1.15°, about 29 Quest 3 pixels of em height). Tried on a
   Quest 3 on 2026-12-03, 20 mrad was legible, so 20 mrad is the floor, not
   24; nothing smaller. Titles 34 to 44 mrad. Button labels and card names
   stay at 24 to 26 mrad where the layout has the room.
3. **Reach with a ray or a pinch.** Every control is at least 60 mrad (3.4°)
   in its smaller dimension, with 15 mrad between neighbours. Nothing needs a
   grip button, a thumbstick or two hands; those are shortcuts.
4. **At a comfortable distance.** Panels stand 1.5 to 1.6 m away, near the
   headset's focal distance, centred 8° to 10° below eye level, no wider than
   50° so that nothing is read at the edge of the lenses.
5. **Measured from the head, not the floor.** Heights follow the visitor's
   real eye height at the moment a panel is placed, so seated and standing
   visitors get the same view of it.
6. **The gradient is always there.** It needs no download, draws in two
   calls, and is what the visitor sees whenever anything else is late,
   missing or loading.
7. **Reuse.** The background kinds, the panel drawing code, the settings and
   help pages, the pointer and the fade are the ones that exist.

## 3. The flow

```
 2D page                         in the headset
┌──────────────────┐
│ Welcome screen   │  Enter VR   ┌───────────────────────────────┐
│  Enter tour ─────┼──┐ ┌───────►│ HOME                          │◄─────────────┐
│  Enter VR ───────┼──┼─┘        │ gradient / photo / small splat│              │
│  directory       │  │          │ panel: title, Enter tour,     │   Home       │
└──────────────────┘  │          │ scene cards, Settings, Help,  │ (wrist menu) │
        ▲             │          │ Exit VR                       │              │
        │ Exit VR     │          └──────┬───────────────▲────────┘              │
        │ (from home) │   a card or     │               │ Cancel,               │
        │             │   Enter tour    ▼               │ Back to home          │
        │             │          ┌───────────────────────────────┐              │
        │             │          │ WAITING PLACE                 │  Try again   │
        │             │          │ plain gradient + loading card │◄──────┐      │
        │             │          │ that stays with the visitor   │       │      │
        │             │          └──────┬────────────────┬───────┘       │      │
        │             │    first view   │                │ failed        │      │
        │             │    is ready     ▼                ▼               │      │
┌───────┴──────────┐  │          ┌──────────────┐  ┌───────────────┐     │      │
│ Scene in the     │◄─┘          │ IN THE SCENE │  │ failure card  ├─────┘      │
│ page (as today)  │  Enter VR   │ wrist dock   │  └───────────────┘            │
│  Enter VR ───────┼────────────►│ and menu, as ├────────────────────────────────┘
│                  │◄────────────┤ today        │  another scene (wrist menu,
└──────────────────┘   Exit VR   └──────┬───────┘  bubble, link): to the
                    (from a scene)      └────────► waiting place and back
```

![The welcome screen with Enter VR](shots/welcome.jpg)

In words:

1. **Welcome screen, flat.** Where immersive VR is available the screen has
   **Enter VR** beside **Enter tour**. Enter tour does what it does today.
2. **Enter VR** asks the browser for a session. No scene is loaded. When the
   session starts the visitor is in the home, the panel in front of them.
3. **Home.** They look around, choose a scene card or **Enter tour** (the
   tour's starting scene), or open Settings or Help, or leave.
4. **Choosing a scene** fades the view (the 220 ms black fade that exists)
   into the **waiting place**: the plain gradient and the loading card. The
   home's photo or splat is released.
5. **When the scene's first view is ready** the view fades again and the
   visitor is in the scene, at its entry view, with the wrist dock, as today.
6. **Inside a scene** everything is as today, except: going to another scene
   (wrist menu, a scene bubble, a link in a story) passes through the same
   waiting place; and **Home** in the wrist menu goes to the VR home without
   leaving VR.
7. **Entering VR from inside a scene** in the flat page works as today and
   lands in that scene.
8. **Leaving.** Exit VR at home returns to the welcome screen in the page.
   Exit VR in a scene returns to that scene in the page, as today. If the
   session ends by itself (headset taken off), the page shows what the
   visitor last had: the welcome screen with Enter VR, or the scene with
   "Resume VR" as today.

## 4. The home environment

### The three kinds

| Kind | What the visitor stands in | Download | Drawn as | Cost in the headset |
| --- | --- | --- | --- | --- |
| **Gradient** (default) | Two colours blending at the horizon, and on the floor a soft glow 6 m across that only fades outward, with no drawn line or ring (a ring on the floor was tried and removed after the Quest 3 check on 2026-12-03: "a weird circle on the ground") | nothing | the hemisphere blend of `BackgroundLayer.solid` on one inside-out sphere, and one textured disc | two draw calls, one 256 px texture. Holds any refresh rate |
| **Photosphere** | The author's 360° image all around, at any distance | one image: about 1 to 3 MB at 4096 × 2048, 4 to 12 MB at 8192 × 4096 | `scene.background` with equirectangular mapping, as scene panoramas are | one draw call; about 43 MB of texture memory at 4096 wide, about 170 MB at 8192. Same image for both eyes: it has no depth, which is correct for something far away and makes near things in the photo look large and flat |
| **Small splat** | A small captured place around the visitor | one `.sog` file, all of it before anything shows | a splat asset through `backend.createAsset`, as scene backgrounds are | **not known to hold frame rate**, see below |

The floor disc is drawn for the gradient only. A photo and a splat bring
their own ground, and a disc at the real floor would not agree with it.

With no authoring at all the home is the gradient in the viewer's own dark
blue-grey: top `#22323d`, bottom `#0b151d` (the present clear colour). A tour
made before this feature gets that.

### The splat kind and frame rate

"The home must hold frame rate trivially" and "a splat home" pull against
each other. In the repository's measurements a Quest 3 at full eye resolution
drew 90,342 splats of a real scan at 27.6 frames a second, against 85 with no
splats. Those were large outdoor splats; a small, compact object may do much
better, and the object inspector suggests it does, but no number exists.

So the splat kind is specified here and built last, behind a measurement
(plan T11): find the largest single `.sog` that holds the headset's refresh
rate in the home with the panel shown, at full eye resolution. Only if that
size is useful is the kind offered to authors, with that size as its stated
limit. Until then the schema accepts it and the viewer can draw it, which is
how it is measured, but the Studio does not offer it. This is decision 1 for
the owner.

### How the author chooses

One optional field, `project.vrHome`, of the existing `BackgroundSchema`.
One new section in **Tour settings**, after Cover image:

```
VR home
What headset visitors stand in before they choose a scene.

Background type   [ Solid color ▾ ]        ← the existing BackgroundEditor
Top hemisphere color      [■]
Bottom hemisphere color   [■]
Colors blend softly at the horizon.
```

It is the `BackgroundEditor` component as it is, with its three types. No
other setting is added: no panel position, no card size, no switch for the
home itself. A tour always has a VR home, because without one a headset
visitor has nowhere to wait.

| Background type | Becomes | Extra text in this section only |
| --- | --- | --- |
| Solid color, two colours | Gradient | none |
| Equirectangular panorama | Photosphere | "A 360° image twice as wide as it is high. 4096 × 2048 suits every headset; larger images take longer to appear and more memory." |
| Gaussian splat | Small splat | "Choose one small .sog file. Visitors download all of it before it appears and see the gradient until then." The picker accepts a single `.sog` only. Offered after plan T11 |

For a panorama or a splat the gradient behind it uses the default colours.

A scene's own background is not reused for the home, and the home's is not
applied to scenes: a scene's background is aligned to that scene.

| | |
| --- | --- |
| ![Photosphere](shots/home-photo-24.jpg) | ![Small splat](shots/home-splat-3.jpg) |
| Photosphere (a drawn stand-in), 24 scenes | Small splat (a drawn stand-in), 3 scenes |

### Slow, failed, missing

The visitor always enters into the gradient at once. Then:

- The photo or splat starts downloading when Enter VR is pressed; in a
  browser that reports VR as available it is fetched into the browser's cache
  once the tour's configuration is read, at low priority, so that it is
  usually there already.
- When it is ready it fades in over 0.6 s. Nothing announces that it is
  loading; the gradient is a complete home.
- If it fails, or the file is missing, or the device refuses the texture,
  the home stays the gradient. The visitor is told nothing; there is nothing
  they could do. The Studio's asset validation and export report a missing
  file to the author, as for any referenced asset.
- A photosphere wider than the device's largest texture is drawn smaller by
  the viewer (scaled down once on a canvas), never refused.
- Leaving home for a scene releases the photo or splat; coming home loads it
  again from the browser's cache, gradient first.

## 5. The home controls

### Where the panel is

```
            side view (standing, eye 1.65 m)             top view

   eye ●─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ┬ 1.65 m                 panel 1.36 m
        ╲  8° down                ┃ top    2.04 m      ┌───────────────┐
         ╲                        ┃                     ╲      46°    ╱
          ╲───────────────────────╋ centre 1.43 m        ╲           ╱
                                  ┃                        ╲   1.6 m ╱
                                  ┃ bottom 0.82 m           ╲       ╱
   floor ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━              ╲  ●  ╱ visitor
            ◄────── 1.6 m ──────►
```

| | Value | Why |
| --- | --- | --- |
| Distance | 1.6 m | near the focal distance; a ray reaches it without stretching; the present far placement is 1.75 m |
| Size | 1.36 m wide, 1.22 m high: 46° × 42° | three cards across at 14° each; fits well inside the clear part of the lenses |
| Shape | flat, upright, facing the visitor | at the edges, 23° off axis, text is 8 % narrower: acceptable; flat keeps the present drawing and ray code. A curve is not needed below about 60° |
| Centre | 8° below eye level (0.22 m lower than the eyes) | the resting line of sight |
| Vertical extent | from 13° above to 28° below eye level | the lowest row is the footer, used least |
| Seated | the same, measured from the seated eye height: at 1.20 m eye height the panel's bottom edge is 0.37 m above the floor | "local-floor" gives the real height |
| Scale | × `xrUnit`, which is 1 at home | |

The panel is **anchored in the room**: its place is kept in the headset's own
floor space and converted to the world every frame, so it stays put when the
visitor leans in to read, and stays with them whatever the tour does to their
position. It does not follow head turns: at home the visitor must be able to
look all around the photo or the splat without a panel trailing after them.
It is brought back in front of them:

- when the session starts, and when the system recentres (the reference
  space's `reset` event);
- when they ask: grip button, the left controller's menu button, or the
  button on the wrist dock (which is how a visitor using hands asks);
- when they have stepped more than 0.6 m from where they stood, or their eye
  height has changed by more than 0.25 m for a second (sat down, stood up).

Seated visitors who cannot turn their body turn the surroundings instead:
the right stick turns the view in 30° steps (or smoothly, by the existing
setting), and the panel, being anchored to the room, stays in front of them.

### What is on it

```
┌────────────────────────────────────────────────────────────────────────┐
│  EXAMPLE HERITAGE TRUST                              ┌───────────────┐ │
│  Saltmarsh Light                                     │  Enter tour   │ │
│  A walk around the lighthouse station, from the      └───────────────┘ │
│  causeway to the lamp room.                                            │
│                                                                        │
│  Choose a scene                                              24 scenes │
│  ┌──────────────────┐  ┌──────────────────┐  ┌──────────────────┐     │
│  │ ▚ Start here     │  │                  │  │                  │     │
│  │     preview      │  │     preview      │  │     preview      │     │
│  │                  │  │                  │  │                  │     │
│  ├──────────────────┤  ├──────────────────┤  ├──────────────────┤     │
│  │ Tidal Causeway   │  │ Keeper's Cottage │  │ Lamp Room        │     │
│  └──────────────────┘  └──────────────────┘  └──────────────────┘     │
│  ┌──────────────────┐  ┌──────────────────┐  ┌──────────────────┐     │
│  │     preview      │  │     preview      │  │     preview      │     │
│  ├──────────────────┤  ├──────────────────┤  ├──────────────────┤     │
│  │ Boat Shed        │  │ Signal Mast      │  │ Oil Store        │     │
│  └──────────────────┘  └──────────────────┘  └──────────────────┘     │
│                                                                        │
│  ‹   1 / 4   ›                        Settings     Help     Exit VR    │
│  made with 3DGS Perspectives Studio                                    │
└────────────────────────────────────────────────────────────────────────┘
```

| Part | Size at 1.6 m | Content |
| --- | --- | --- |
| Panel | 1.36 × 1.22 m, padding 0.06 m | glass as the wrist menu: `rgba(0,0,0,.66)` under `--glass-strong` from `appearance.glassShade`, 1 px light edge |
| Brand line | 20 mrad (32 mm) | `branding.name`; the logo before it, at most 0.20 × 0.08 m. Absent when the tour has neither |
| Title | 44 mrad (70 mm), one line, cut with "…" | `project.title` |
| Description | 20 mrad (32 mm), across the panel under the title; the panel grows with it up to five lines | `project.description` as plain text, **all of it**. Links in it are plain text. Longer than five lines it is paged, five lines at a time, in a narrower block with Back and More buttons and "n / m"; the thumbstick up or down with the ray on it pages too. It is never cut with an ellipsis (issue #29: the owner saw a few lines and then "…"). Absent when empty |
| Enter tour | 0.38 × 0.11 m (13.5° × 3.9°), label 26 mrad | the tour's starting scene. Reads **Back to {scene}** while the scene the visitor came from is still ready |
| Heading row | 22 mrad | "Choose a scene" and, right, "{n} scenes". Absent for a one-scene tour |
| Cards | 0.385 × 0.29 m each (13.7° × 10.3°), 0.0425 m apart, rows 0.04 m apart | see below |
| Pager | buttons 0.11 × 0.10 m, "1 / 4" at 22 mrad between them | only with more than six scenes |
| Settings, Help, Exit VR | 0.26 × 0.10 m each (9.3° × 3.6°), label 24 mrad | |
| Credit line | 20 mrad, muted | the first line of `branding.footer`, then the Studio credit unless the tour turned it off. Absent when both are |

Canvases are drawn at 900 pixels per metre (one canvas pixel is 0.7 mrad at
1.6 m, about one headset pixel), so 20 mrad text is 29 px on the canvas.

What the 2D welcome screen has, and where it is in VR:

| 2D | VR home |
| --- | --- |
| Brand, title, description | panel header |
| Cover image | T5a: the preview of a starting scene that has none (as `fallbackCover` is for loading today). The owner wants the panel to reach parity with the 2D title screen, so the cover treated as the 2D page treats it (a tinted backdrop behind a glass panel) is T5b, with the brand logo image |
| "Start exploring" menu and Enter tour | Enter tour and the cards |
| Directory: scenes | the cards |
| Directory: search box | left out, see below |
| Directory: Views, Bubbles | left out of the home, see below |
| Settings | Settings: the wrist menu's Settings pages, as they are |
| Controls help, "Show me around" | Help: the wrist menu's Tour help page, with the rows that apply at home. The guided tour is built from page elements and stays in 2D |
| Footer and credit | credit line |

### Scene cards

| | |
| --- | --- |
| Size | 0.385 m wide, image 0.385 × 0.217 m (16:9), name strip 0.075 m |
| On a Quest 3 | the image is about 345 pixels wide: a 320 px thumbnail is shown at nearly one image pixel per headset pixel |
| Name | 24 mrad, one line, cut with "…"; the card under the pointer shows the name in full on up to two lines |
| Count | three per row, two rows, six per page |
| Order | the tour's own scene order |
| Fewer than six | 1: the one-scene layout below. 2 or 3: one row, centred, the panel 0.33 m shorter. 4 to 6: two rows, the last row centred |
| More than six | pages of six. The pager's two buttons, or the thumbstick pushed left or right **while that controller's ray is on the cards** (the rule the story reader uses for scrolling); otherwise the stick turns the view. Hands use the buttons. The page with the starting scene, or the scene just left, is shown first |
| Starting scene | a tag "Start here" on its image, until the visitor has been in any scene |
| Scene just left | a light-blue edge, a tick, and the tag "You were here" (the wrist gallery's `active` look); it replaces "Start here" |
| Pointer on a card | the card comes 3 cm nearer and grows 5 % over 0.12 s, its edge turns light blue `#aee1fb`, the ray turns `#80b7d4` (as today). Nothing else moves |
| Pressed | the card dims to 85 % while the trigger or pinch is held; release on the same card selects it (the rule `triggerEnd` has) |
| Selected | the edge flashes white for 0.12 s, then the fade to the waiting place begins |
| Preview | stereo pair if the scene has one and it has loaded; else the scene's thumbnail (`sceneThumbnail`); else the placeholder |
| No preview | the wrist gallery's placeholder (a dark blue-grey gradient with the scene icon) and the scene's number, large and faint, so that a tour without any previews is not six identical tiles |
| While an image loads | the placeholder; the image replaces it with a 0.15 s fade. The thumbnail is inside `tour.json`, so it is there at once; a stereo pair follows when its file arrives |

![Stereo cards, with what each eye is given](shots/home-stereo-inset.jpg)

**One scene.** No grid, no heading: one large card, 0.72 × 0.405 m (25°),
with the scene's preview and name, and Enter tour beside the title. The panel
is 1.36 × 1.02 m.

![A one-scene tour](shots/home-one-scene.jpg)

**Forty scenes.** Seven pages. Nothing else changes; "40 scenes" in the
heading row and "1 / 7" in the pager say how much there is.

![Forty scenes, seated](shots/home-photo-40-seated.jpg)

### Search, views and bubbles

- **Search is left out.** An immersive session has no system keyboard and no
  page elements, so search would need a keyboard built from panels: a new
  system for one text box. Six cards a page with real pictures is browsable
  up to some dozens of scenes. A visitor who wants to search can do it in
  the flat page before entering.
- **Views and bubbles are left out of the home.** Without search, a list of
  every view and bubble of a large tour is hundreds of rows. A scene's views
  are offered where they are today, on the wrist dock inside the scene, two
  at a time with thumbnails; bubbles are met in the scene. A second level in
  the home (a scene's views as cards) is possible with the same grid and is
  decision 3.

### Settings, Help, Exit VR

- **Settings** swaps the home panel for the wrist menu's panel in its far
  placement (1.09 × 1.14 m, on the home panel's anchor), opened on the
  Settings tab, with Back returning to the home panel. Its tab bar shows
  Settings and Tour help only: Scenes and Home are the home panel itself.
  Every page and string is the existing one (`getWristSettingsPages`).
- **Help** opens the same panel on Tour help, with the rows that apply at
  home (wording table).
- **Exit VR** asks the existing question ("Leave virtual reality?" — Stay in
  VR / Exit VR) and ends the session. The page then shows the welcome screen.

### Controllers and hands

| | Controllers | Hands |
| --- | --- | --- |
| Point | either controller's ray | either hand's ray |
| Select | trigger: press and release on the same control | pinch and release |
| Change page | the pager buttons, or thumbstick left/right with the ray on the cards | the pager buttons |
| Turn the surroundings | right stick (left if sticks are swapped) | pinch with the left hand away from any control and drag, as in scenes |
| Bring the panel in front | grip, or the left controller's menu button, or the wrist button | the wrist button, pinched with the other hand |
| One controller or one hand only | everything above with that controller; the wrist dock is then 0.65 m ahead, low and to one side, as today (`positionWristDock`) | everything above with that hand; the dock is where it is for one controller, and is pinched there |

The wrist dock at home is the dock's bar with the tour's title where the
modes are and one button (home icon, "Bring the menu here"). No modes, no
saved views.

There is no teleport and no stick movement at home. The comfort shield has
nothing to do. Tour audio is silent, as at the 2D home screen.

## 6. Stereo preview cards (#21)

### What a stereo preview is

One image file per scene: a **side-by-side pair**, the left eye's picture in
the left half, 1280 × 360 pixels (each eye 640 × 360), JPEG at quality 0.8,
about 80 to 150 kB. It is kept as a file in the project's `media/` folder
and named by the new optional field `scene.stereoThumbnail` (a file
reference, like `scene.thumbnail`).

It is a file and not a data URL in `tour.json` because only headset visitors
use it: inside `tour.json` forty of them would add about 5 MB to what every
visitor downloads before the welcome screen appears. As files, a headset
fetches the six on the page in front of it.

640 pixels per eye is enough for the largest place a preview is shown, the
one-scene card (25°, about 630 Quest 3 pixels).

### Showing it

A card with a stereo preview is one image plane with one texture, the whole
side-by-side picture. Its material takes the left half (`uv.x` 0 to 0.5)
when drawing the left eye and the right half when drawing the right eye. The
eye being drawn is known in the shader: three's own camera nodes already pick
each eye's matrices by `builtin('gl_ViewID_OVR')` when the XR camera is a
multiview camera and by the `cameraIndex` uniform otherwise
(`nodes/accessors/Camera.js`, three 0.186.1). The card's material does the
same, in the vertex stage, and passes the half's offset on to the fragment
stage. It is a node version of the `MeshBasicMaterial` every panel uses; no
WebXR layer is needed. The plane is also the card's hit plane.

Two planes on three's per-eye layers (1 for the left eye, 2 for the right)
would need no shader at all, and the first draft of this design chose them.
They do not work on the path a Quest is expected to take: with multiview,
both eyes are drawn in one pass and `WebGLBackend` tests an object against
each eye's camera only when `isMultiViewCamera === false`, so both planes
would reach both eyes. They are kept only as a way to cross-check the
non-multiview path.

Plan T13 begins with a picture that says L and R on the Quest, on the
default path and with multiview off, before anything else is built on it.

The halves are sampled half a texel inside their edge so that the other
eye's picture never bleeds in at the middle.

### When stereo, when mono

| Situation | Shown |
| --- | --- |
| VR home card, hero card, loading card, and the scene has a stereo preview that has loaded | stereo |
| The stereo file is still loading, failed, or is not a 2.6:1 to 4:1 image | the mono thumbnail, without a message |
| The stereo preview was captured by the first build (`stereo-capture-<id>.jpg`, "How much depth" below) | the mono thumbnail, until the Studio captures it again |
| The scene has no stereo preview (every tour made before this) | the mono thumbnail |
| The wrist menu's scene gallery inside a scene, and the scene has a stereo preview that has loaded | stereo (the owner's request after the Quest 3 look). With the depth of a visitor's own eyes ("How much depth" below) a card's disparity scales with its size, so the small card near the hand has little |
| The flat page, the Studio | mono |

There is no visitor setting for it. The depth is small (below) and sits
behind the card, like a shallow box.

### How much depth: a visitor's own eyes, the card as a window

The owner's judgement in the Quest 3 on the first build: too much parallax.
That build fitted the distance between the two cameras to the view, so that
the farthest thing always reached one thirtieth of the picture's width; for a
scene whose nearest thing is 10 m away that was 55 cm between the cameras,
nearly nine times a person's eyes. The depth is now the visitor's own:

- **The two cameras are one interpupillary distance apart**, in the
  visitor's metres at that view: `base = ipd × unit`, `ipd` 63 mm (a
  standard adult; every capture is made in the Studio, outside a session,
  so there is no headset to read one from), `unit` the world units in one of
  the visitor's metres there: `unit = 1 / vrWorldScale(scene, view)`, the
  scene's VR scale times the view's (`visitorMetre`). VR scale 2× makes the
  world feel twice as large, so the visitor's eyes are half as many world
  units apart (NAVIGATION_SETTINGS.md): at VR scale 2.5 the base is
  0.063 / 2.5 = 25 mm of world, and an aerial view shown small, at VR scale
  0.02, has its cameras 0.063 / 0.02 = 3.15 m apart, as wide as the giant
  visitor's eyes there. Distances are measured in world units, so the
  scene's own transform is already in them. (Until issue #50 the base was
  `ipd × vrScale`, the relation inverted: such an aerial view got 1.26 mm
  and no depth.)
- **The card is a window.** A card `α` wide (the angle it subtends; 13.7°
  for a grid card at 1.6 m) shows a picture `hfov` wide (the capture's
  horizontal field of view, one eye). At its middle it magnifies angles by
  `m = α / (2·tan(hfov/2))`. A point at depth `z` has, on the card, the
  angular disparity relative to the window (the nearest point, `near`, sits
  on it)

  `δcard(z) = α · base / (2·tan(hfov/2)) · (1/near − 1/z) = m · δeyes(z)`,
  with `δeyes(z) = ipd·unit·(1/near − 1/z)`, `unit = 1 / vrWorldScale`

  the disparity the visitor's own eyes would see standing at the view.
  Sizes on the card are multiplied by the same `m`, so every object has, for
  its size, the depth it has from the starting view, on a card of any size
  (grid card, hero card, loading card, wrist menu): one pair serves them
  all. Taking a base of `ipd / m` instead would give the full disparity of
  standing there (`δcard = δeyes`) on a picture shown at a seventh of its
  size, which is the over-deep "toy" look the owner saw, and more.
- **Nothing comes out of the window.** The nearest thing (the 5th percentile
  of the rays) is on the card's surface, everything else behind it, so
  nothing is cut off by the card's edge in one eye only.
- **One comfort ceiling remains**: the farthest thing is never more than
  one thirtieth of the picture's width behind the window (the
  stereographers' rule of thumb). With open sky behind, it binds only when
  the nearest thing is nearer than `ipd·unit / (2·tan(hfov/2) / 30)`, 1.14 m
  for a view 79° wide at VR scale 1 (57 m at VR scale 0.02); there the
  cameras come closer than the eyes. The cameras are also never more than
  `0.2 × near` apart.

Worked numbers (a view 80° wide, `m` = 0.1425 on a grid card, both in
`tests/stereo-preview.test.mjs`):

| View | Visitor's eyes there, `δeyes` | Grid card, `δcard` | The first build |
| --- | --- | --- | --- |
| walls at 2 m and 12 m | 1.50° | 0.214° (1.56 % of the width, 10 px of 640) | 0.457°, 2.1 × |
| 10 m to open sky | 0.36° | 0.051° | 0.457°, 8.8 × |

A far view thus has little depth on a card, as it has to a visitor standing
there. Head tilt turns part of the disparity vertical; at the ceiling (0.46°
on a grid card) and 20° of tilt that is 0.16°, which is tolerable.

**Pairs captured by the first build** (`media/stereo-capture-<id>.jpg`)
are captured again by the Studio on its own: when a scene with such a pair
is opened (thumbnail source "Starting viewpoint screenshot"), once it has
been drawn, from its starting view, while the camera still stands there
(Free fly leaves the view behind without moving, so the Studio counts the
starting view as shown while the camera has not moved from where the scene
opened it). A scene that opens in Walk is not captured on its own: Walk
puts the camera at the walking start, away from the starting view (found on
a real tour on Windows). **Refresh starting screenshot** captures it in
every mode, and that is what the readiness line names. A view's old pair is
captured again when the view is shown. The new file is named
`media/stereo-capture-eyes-<id>.jpg`, and the name is how the Studio tells
the two apart (`isOutdatedCapture`). It goes in as an automatic view
picture does: no Undo step, the project unsaved as after a new view picture,
"Making the 3D preview…" meanwhile. A chosen (custom) picture
(`media/stereo-<id>.jpg`) is never captured again and is shown as it was
supplied.

**Pairs captured before issue #50** at a VR scale other than 1 have the
wrong base (`0.063 × vrScale` instead of `0.063 / vrScale`); they stay as
they are, and **Refresh starting screenshot** (for a view, Update from
camera) captures a correct one.

Until then the old pair is in the tour but not shown: `sceneStereoPicture`
and `viewStereoPicture` give nothing for it, so its VR cards show the flat
picture. Flat rather than the old depth: the owner judged the old pairs far
too deep in the headset (up to nine times a visitor's depth on far views),
and a flat card is what every tour had before stereo previews. Before
publishing, the readiness list names each scene and view whose pair was made
by an earlier version, with what to do (Refresh starting screenshot for a
scene, show the view for a view); a warning, never a refusal.

### Capturing it in the Studio

The Studio already captures a thumbnail 1.1 s after arriving at a view
without one (`thumbnailPending`, `thumbnail()`, `onViewpointThumbnail`).
When that view is the scene's starting view and the scene's thumbnail source
is "Starting viewpoint screenshot", the Studio captures the stereo pair in
the same moment:

1. **Measure the depth of the view.** Cast a grid of 7 × 5 rays through the
   picture against the scene (`this.ray.intersectObject(this.mesh)`, which
   picking already uses) and take the distances of the hits: `near` is the
   5th percentile, `far` the 95th, or infinity when fewer than three
   quarters of the rays hit anything.
2. **Choose the distance between the two cameras**: one interpupillary
   distance in the visitor's metres, `0.063 × unit` with
   `unit = 1 / vrWorldScale`, so `0.063 / vrScale` world units, under the
   comfort ceiling (above).
3. **Render twice**, the camera moved half the base to the left and to the
   right along its own right-hand direction, both looking the same way, each
   picture shifted sideways (`camera.setViewOffset`) so that `near` falls on
   the same pixel in both. Editor helpers are hidden as for the thumbnail.
4. **Save** the 1280 × 360 JPEG through a new handler,
   `asset:preview-save`, which writes it into `media/` and returns the
   reference for `scene.stereoThumbnail`.

If fewer than six rays hit anything (a view of open sky), no stereo preview
is made and the card stays mono.

The capture follows the thumbnail: a scene whose starting view gets a new
thumbnail (the button under Scene thumbnail that retakes it) gets a new
stereo pair. Nothing is captured for other views.

### Views' stereo previews

Every view but a scene's starting view can have a stereo preview of its
own, `viewpoint.stereoThumbnail` (the owner's request after the Quest 3
look). It is the same kind of file as a scene's, saved by the same handler
into `media/`, not a data URL in `tour.json` (a view's flat picture is one;
forty pairs there would add about 5 MB to what every visitor downloads), so
it is listed in Assets (Places: "{scene} › View “{name}” › 3D preview for
VR"), travels with a published tour, and a missing or unreadable one is a
readiness warning naming the view. The Studio captures it with the view's
picture: when a view without a picture is arrived at, and when Update from
camera retakes the picture (from that pose, a frame later, only if the
camera has not moved). A pair captured with the old base is captured again
when the view is next shown, and until then its cards are flat (above). A view the
author goes to while its scene is still opening is where the scene opens,
so its picture and pair are taken once the scene is drawn. The viewpoint inspector has the same row as
the scene's, "3D preview for VR", with Choose… for a custom side-by-side
picture and ✕; a chosen picture stays until the author clears it. The
starting view's cards use the scene's captured preview (it was captured
from that view); a chosen scene picture is the scene card's only.

The VR places that show a view card show the pair as the scene cards do:
the wrist dock's saved views (a plane over each card, empty until the pair
arrives, then the card with its name drawn in both halves). The VR home has
no view cards (decision 3). Outside VR nothing changes.

### Custom stereo previews

Scene → Scene thumbnail gains one row:

```
Scene thumbnail
Thumbnail source   [ Starting viewpoint screenshot ▾ ]
[ picture ]
3D preview for VR    Captured from the starting view.
[ left | right ]     [ Choose side-by-side image… ]  [ Clear ]
```

A custom image must be one side-by-side picture, left eye on the left, in
JPEG, PNG or WebP, with a width between 2.6 and 4 times its height. Each
half is cropped to 16:9 about its middle and the whole is saved at
1280 × 360. Anything else is refused with one sentence (wording table). With
the thumbnail source set to "Custom image" nothing is captured
automatically: the flat picture and the 3D one should show the same thing,
and only the author can supply that.

### Older tours

A tour without `stereoThumbnail` shows mono cards, which is what it has
today in the wrist gallery, larger. Opening such a tour in the new Studio
and visiting a scene's starting view does not add a stereo preview by
itself, because that view already has its thumbnail; the author presses
"Refresh starting screenshot" under Scene → Scene thumbnail, which already
deletes the starting view's thumbnail and goes there so that it is taken
again. (Plan T12 adds "Capture 3D previews for all scenes" only if the owner
wants it: decision 6.)

## 7. The loading card that stays with the visitor (#22)

### The waiting place

Whenever a scene is being loaded in VR, from the home or from another scene,
the visitor is in the **waiting place**: the plain gradient (the home's two
colours, or the defaults) all around, the floor disc, and the loading card.
Nothing else is drawn. The scene that is arriving is not shown until its
first view is ready.

The gradient is chosen for a reason beyond cost: it looks the same from
every position and every heading. The viewer has to put the visitor at the
new scene's entry view and turn them to its heading (`jump`,
`pendingXRHeading`); in the waiting place that move cannot be seen. A photo
or a splat would visibly swing.

In code terms it is a shell: the gradient sphere and disc drawn in the
overlay, after the scene and before the panels, centred on the head. The
arriving scene loads underneath as today, and stays visible to the renderer: the
backend leaves out of its composition, and never counts as presented, a splat asset
whose mesh or any parent is not `visible` (`RadixBackend.attached`), so an invisible
asset would neither load its first coverage nor ever satisfy `firstDisplay`. Built
in plan T3b: the shell, drawn in the overlay after the scene with the depth test off,
hides it. The emulated headset check reads a pixel beside the card in each eye and it is
the gradient's colour.

The waiting place needs the home's shell, so it comes after the home (plan
T3b). The card's anchoring, which is what fixes #22, does not: it is built
first and alone (plan T3), and a tour whose visitors never see the home
already gains from it, because #22 happens today between any two scenes.

### Where the card is

The same room anchor as the home panel, with one more rule: **it turns to
stay in front**.

| | Value |
| --- | --- |
| Distance | 1.5 m |
| Size | 1.04 × 0.48 m (38° × 18°) |
| Centre | 10° below eye level |
| Kept in | the headset's floor space (the reference space), as a heading, a standing point and a height; converted to world coordinates every frame through the rig |
| Follows a head turn | when the visitor looks more than 30° to the side of the card's middle for 0.3 s, the card swings round to in front of them: an ease with a 0.12 s time constant, never faster than 120° a second, about 0.4 s in all |
| Follows steps | when the head is more than 0.35 m from the standing point |
| Follows height | when the eye height differs by more than 0.25 m for 0.5 s |
| Otherwise | still. It does not move with small head movements, so it can be read |
| When the tour moves the visitor | nothing to do: the room did not move |
| When the VR scale changes (`vrScale`) | sizes and distance are multiplied by `xrUnit` the same frame |
| While the system menu is open or tracking is lost | frozen |

Why not locked to the head: a panel fixed to the head shakes with it, cannot
be looked at edge to edge, and is the classic uncomfortable choice. Why not
left in the world: that is today's fault. A room anchor with a dead zone is
still while read and never lost.

### What it shows

```
┌─────────────────────────────────────────────────────────────────┐
│ ┌──────────────────────┐   NEXT DESTINATION                     │
│ │                      │   Keeper's Cottage                     │
│ │   preview (stereo    │   Downloading scene                    │
│ │   when there is one) │   ▓▓▓▓▓▓▓▓▓▓▓░░░░░░░░░░░░░░  42 %     │
│ │                      │                                        │
│ └──────────────────────┘                           [ Cancel ]   │
└─────────────────────────────────────────────────────────────────┘
```

| Part | Size | Content |
| --- | --- | --- |
| Preview | 0.36 × 0.20 m (14°) | the scene's stereo preview, else its thumbnail, else the tour's cover, else the placeholder |
| Eyebrow | 20 mrad | "NEXT DESTINATION" (the 2D loading screen's) |
| Name | 34 mrad, up to two lines | the scene's name |
| Phase | 22 mrad, one line | `loading.phase`, as the 2D screen shows it |
| **Progress slot** | bar 0.44 × 0.014 m, percentage at 22 mrad to its right | **#24 fills this.** Until then the bar shows `completed / total` as today and the percentage is absent. The card reads a fraction and an optional text; it does not work them out |
| Slow line | 20 mrad, under the preview | after 10 s: "Still loading. This can take a while on a slow connection." **#26 replaces this line** with its own wording while it retries |
| Cancel | 0.22 × 0.10 m | stops the load and goes to the home |

The card is built once per load and updated in place: a progress message
changes the bar's width and redraws one small text canvas. The preview is
loaded once.

Where the other issues attach:

- **#24** (progress and percentages): the progress slot above, and the same
  two values on the 2D `SceneLoading` card.
- **#26** (retrying on slow connections): the slow line above while retries
  run; the failure card below only after it gives up.
- **#23** ("Downloading detail"): not on this card. It belongs in the scene
  after the first view, on the wrist dock's status line (`status` in
  `createWristDock`), which is always in reach and never in the way.
- **#14 / #19** (2D scene selector, mobile UI): the Enter VR button's place
  on the welcome screen (section 9) is the one point of contact. The VR
  home's cards take their order, names and previews from the same
  `tourDirectory` entries of kind `scene`.

### If it fails

The card is replaced, in the same place, by the failure card:

```
┌─────────────────────────────────────────────────────────────────┐
│  ⚠  This scene did not load                                     │
│     Keeper's Cottage could not be loaded. Check your            │
│     connection and try again.                                   │
│                                    [ Back to home ] [ Try again ]│
└─────────────────────────────────────────────────────────────────┘
```

- **Try again** loads the same destination (`pendingDestination`).
- **Back to home** goes to the home.
- A scene the viewer cannot show at all (`renderIssue.unsupported`) says so
  and offers only Back to home.
- The wrist menu no longer opens by itself on a failure. The raw error text
  goes to the browser console and to the 2D page's status line, as today.

![The loading card, turned to stay in front](shots/loading-follow.jpg)
![The failure card](shots/failed.jpg)

Today, for comparison (the mockup's "Today" switch): the panel is left where
it was put, here eight metres off, while the next scene's first splats arrive
in the dark.

![Today: the loading panel left behind](shots/loading-today.jpg)

### How this avoids the present fault

Today the panel's position is a world position worked out once. In the
design it is never a world position: it is a pose in the visitor's room,
re-expressed in the world each frame from the rig's current matrix. `jump`,
`placeFeet`, `turnXR` and `syncXRScale` change the rig; the card follows by
construction. The head-turn rule covers what the visitor does themselves.

## 8. Every state

| State | What the visitor meets |
| --- | --- |
| No VR on this device | The welcome screen as today. No Enter VR |
| Viewer still starting | Enter VR is shown but disabled, with the existing "Preparing 3D viewer…" |
| VR could not start | The existing sentence from `reportXRSessionError` under the buttons, with Retry VR. Shown on the welcome screen too |
| Home, no authoring | Gradient in the default colours, panel, mono cards |
| One-scene tour | Title, description, one large card, Enter tour. No heading, no pager |
| Two or three scenes | One row of cards, centred; a lower panel |
| Four to six | Two rows |
| Forty scenes | Seven pages of six; "40 scenes", "1 / 7" |
| No previews at all | Placeholder tiles with the scene icon and a large faint number each; names carry the meaning |
| Some previews | Each card shows the best it has: stereo, mono, placeholder |
| Long title or names | Title on one line with "…"; names on one line with "…", in full under the pointer |
| No brand, no description, no credit | Those lines are absent and the panel is that much shorter |
| Slow connection, home photo or splat | Gradient at once; the photo or splat fades in when it comes, possibly never |
| Slow connection, previews | Mono thumbnails at once (they are in `tour.json`); stereo pairs replace them as they arrive |
| Slow connection, a scene | The waiting place and the card for as long as it takes; the slow line after 10 s; Cancel always there |
| A scene fails | The failure card: Try again, Back to home |
| The home photo or splat fails | The gradient, silently |
| Hands only | Rays and pinches. Pager buttons instead of the stick. The wrist button brings the panel in front. Left-hand pinch-drag turns the view |
| One controller | Everything with that controller |
| Seated | The panel and cards at the same angles, measured from the seated eye height. The right stick turns the surroundings; the panel stays in front |
| The visitor turns away while loading | The card swings round after 0.3 s |
| The visitor walks while loading | The card re-places itself after 0.35 m |
| A scene with a VR scale other than 1 | The card and gradient keep their apparent size across the change |
| Headset taken off at home | The session ends; the page shows the welcome screen; Enter VR starts again |
| Headset taken off while loading | The load continues in the page as a normal 2D load; "Resume VR" as today |
| System menu opened | Panels frozen, input off (`xrInputSuspended`), as today |
| Enter VR from inside a scene in the page | That scene in VR, as today |
| Enter VR while a scene is loading in the page | The waiting place and the loading card |
| Home chosen in the wrist menu | The home, in VR. Enter tour reads "Back to {scene}" and that scene's card is marked "You were here" |
| WebGL2 instead of WebGPU, with or without multiview | The same. The home has no splats, so nothing depends on the backend except the splat kind and the way a stereo card finds which eye it is drawing (section 6), which has one path for each case |

## 9. Wording

Every string a visitor or author can meet. "Was" is the present text where
one exists.

### Welcome screen (2D)

| Where | Text | Was |
| --- | --- | --- |
| Button, beside Enter tour | Enter VR | (only in the scene header) |
| Its tooltip | Open this tour in your headset | |
| While the session is being requested | Starting VR… | |
| VR start failed | the existing sentences, e.g. "The browser couldn’t start VR. Try again or continue the tour in your browser." | same, shown only inside a scene |
| Its buttons | Retry VR · Dismiss VR message | same |

### VR home panel

| Where | Text |
| --- | --- |
| Brand line | {brand name} |
| Title | {tour title} |
| Description | {tour description}, two lines |
| Main button | Enter tour |
| Main button, coming from a scene that is still ready | Back to {scene} |
| Heading row | Choose a scene |
| Heading row, right | {n} scenes |
| Card, name | {scene name} |
| Card, spoken label | Go to scene: {scene name} |
| Tag on the starting scene | Start here |
| Tag on the scene just left | You were here |
| Pager | {page} / {pages} |
| Pager buttons, spoken labels | Previous scenes · Next scenes |
| Footer buttons | Settings · Help · Exit VR |
| Credit line | {first line of the tour's footer} · made with 3DGS Perspectives Studio |
| Wrist dock at home | {tour title} |
| Wrist dock button, spoken label | Bring the menu here |

### Settings and Help at home

| Where | Text | Was |
| --- | --- | --- |
| Tabs | Settings · Tour help | Scenes · Settings · Tour help · Home |
| Back button | Back | same |
| Settings pages | unchanged (`getWristSettingsPages`) | |
| Help row 1 | Point and select — Aim the ray and press the trigger. | same |
| Help row 2 | With your hands — Point with your hand and pinch to select. | |
| Help row 3 | Look around — Turn your head, or push the {Right/Left} stick to turn the view. | |
| Help row 4 | More scenes — Use the arrows under the scenes, or point at the scenes and push the stick sideways. | |
| Help row 5 | Bring the menu here — Press grip, or select the button on your wrist. | |
| Exit question | Leave virtual reality? — Continue this visit in your browser. — Stay in VR · Exit VR | same |

### Loading and failure

| Where | Text | Was |
| --- | --- | --- |
| Eyebrow | NEXT DESTINATION | same (2D) |
| Name | {scene name} | same |
| Phase | {phase}, e.g. Downloading scene | same |
| Percentage | {n} % (from #24) | inside the phase text for single-file scenes |
| Slow line, after 10 s | Still loading. This can take a while on a slow connection. | |
| Button | Cancel | |
| Failure title | This scene did not load | (wrist menu opens with "{scene}: {error}") |
| Failure text | {scene name} could not be loaded. Check your connection and try again. | |
| Failure text, scene cannot be shown | {scene name} cannot be shown in this viewer. | |
| Failure buttons | Try again · Back to home | Retry scene |

### Wrist menu inside a scene

| Where | Text | Was |
| --- | --- | --- |
| Tab | Home (goes to the VR home at once) | Home, then "Return home?" — "Leave VR and open the tour home screen." — Stay in VR · Return home |
| Help → Wrist menu row | unchanged | |

### Studio

| Where | Text |
| --- | --- |
| Tour settings, section | VR home |
| Under the heading | What headset visitors stand in before they choose a scene. |
| The editor inside | Background type: Solid color · Equirectangular panorama · Gaussian splat, with its present fields (unchanged) |
| Under a panorama | A 360° image twice as wide as it is high. 4096 × 2048 suits every headset; larger images take longer to appear and more memory. |
| Under a splat | Choose one small .sog file. Visitors download all of it before it appears and see the gradient until then. |
| Validation | VR home: choose a background image, or switch to Solid color. · VR home: the splat must be a single .sog file. |
| Scene thumbnail, new row | 3D preview for VR |
| Its status | Captured from the starting view. · None yet. Cards in VR show the flat thumbnail. · Custom image. |
| Its buttons | Choose side-by-side image… · Clear |
| Refused image | This is not a side-by-side pair. Use one picture with the left eye’s view in its left half and the right eye’s view in its right half. |
| No depth to measure | No 3D preview: nothing in this view is near enough to measure. The card will be flat. |
| Help topic | VR home and 3D previews — Headset visitors start in the VR home: set what surrounds them in Tour settings → VR home. Each scene’s card can show a 3D preview, captured with the starting view’s thumbnail or chosen under Scene → Scene thumbnail. |

## 10. Existing tours, and what the Studio gains

**Existing tours need nothing.** Opened by the new viewer, a tour made
earlier has Enter VR on its welcome screen, the default gradient home, its
scenes as mono cards from the thumbnails it already has, and the new loading
and failure cards. Re-exporting is needed only to get the new viewer.

Stored data, all optional:

| Field | Type | Meaning | Absent |
| --- | --- | --- | --- |
| `project.vrHome` | `BackgroundSchema` | what surrounds the visitor at home | default gradient |
| `scene.stereoThumbnail` | file reference | the side-by-side preview | mono card |

An older viewer reading a newer `tour.json` drops both (the schema objects
are not strict). `allReferences` lists both so that export, validation and
publishing carry the files.

**The Studio gains** three things, and no new kind of control:

1. Tour settings → **VR home**: the Background editor, once more.
2. Scene → Scene thumbnail → **3D preview for VR**: a status line, a picker,
   Clear. Capture is automatic with the thumbnail.
3. Help: one topic.

Under the surface: one handler that saves a generated preview into `media/`,
and the stereo capture in the runtime.

Visitor preview in the Studio is a flat window and cannot enter VR, so the
VR home cannot be seen there. The Background editor shows the two colours
and the panorama's picture as it does for a scene; there is no other
preview. An author checks the home in a headset, from an export.

## 11. Decisions for the owner

| # | Decision | Options | Recommended |
| --- | --- | --- | --- |
| 1 | The splat home | (a) Build gradient and photosphere now; measure on the Quest what size of splat holds frame rate; offer the splat kind only with that limit. (b) Offer all three at once and let authors find out | (a) |
| 2 | What surrounds the visitor while a scene loads | (a) Always the plain gradient: one waiting place, the move to the new scene cannot be seen, the home's photo or splat is released before the scene needs the memory. (b) Keep the home's photo or splat until the scene is ready when coming from home | (a) |
| 3 | Views in the VR home | (a) Scenes only; a scene's views stay on the wrist dock inside it. (b) A card opens a second page with that scene's views as cards | (a) now; (b) is cheap to add later on the same grid |
| 4 | Home from inside a scene | (a) Goes to the VR home at once; the scene stays ready and "Back to {scene}" returns to it. (b) Ask first, as today | (a) |
| 5 | How strong the 3D of a preview is | (a) Fitted to each view so the nearest thing is at the card's surface and the farthest one thirtieth of its width behind. (b) Always two cameras 63 mm apart: true to life, and flat for anything more than a few metres away | (a) at first; **changed to (b)** after the owner saw (a) in the Quest 3 ("too much parallax"), with the card as a window and the one-thirtieth rule as a ceiling only (section 6, "How much depth") |
| 6 | 3D previews for scenes that already have thumbnails | (a) The author retakes a scene's thumbnail to get one. (b) Add one menu entry, "Capture 3D previews for all scenes", which visits each scene's starting view in turn | (b) if the owner's tours are to get them soon; otherwise (a) |
| 7 | Which button leads on the welcome screen in a headset's browser | (a) Enter tour stays the main button; Enter VR sits beside it. (b) Enter VR becomes the main button when the browser reports VR | (a): the report is also true on a desktop with a headset attached, and guessing the device from its name is the kind of special case this project avoids |

## 12. Not verified, and what to check on a Quest first

Nothing in this document was tried in a headset. The cloud machine it was
written on has no GPU and no headset; the present behaviour was read from the
source, not observed. The mockup shows one flat eye's view on a screen: it
shows layout, states and wording, and says nothing reliable about
legibility, comfort or depth.

Not verified:

- Every size. 24 mrad as the smallest text to read, 60 mrad as the smallest
  control, 1.6 m and 46° × 42° for the panel are from the present wrist menu's
  numbers and common practice, not from looking.
- That a session started with no scene behaves (the code path exists and is
  not used today), and that it avoids the first-frame stall that scenes have.
- Frame rate at home. Expected at the display's rate because no splats are
  drawn; the repository's one number without splats is 85 on a 90 Hz display.
- The room-anchor rule's feel: the 30° / 0.3 s / 0.4 s numbers.
- Which renderer path the Quest takes (`webgpu-gl` with multiview is what
  the code suggests), and that a material can choose its half of the stereo
  picture by `gl_ViewID_OVR` under multiview and by `cameraIndex` without it,
  with this viewer's own frame output path and `rigidXRViews`. Read in
  three's source, not run. The emulated headset never uses multiview (its
  shims remove `XRWebGLBinding`), so it cannot show this; only a Quest can.
- Whether taking the headset off ends the session on a Quest or only hides
  it (`visibilitychange`). Section 8 describes both outcomes as today's code
  handles them; which one happens was not observed.
- Stereo comfort: the one-thirtieth ceiling on cards of these sizes; that the
  depth-from-rays measurement is good enough to put the nearest thing at the
  window. The first build's base fitted to the view was judged in the Quest 3
  as too much parallax; the base of one interpupillary distance (section 6,
  "How much depth") replaces it and is to be judged there again.
- That the splat pick proxy (`intersectObject(this.mesh)`) gives usable
  depths over a 7 × 5 grid. It is approximate by design (at most 12,000
  proxy splats per asset).
- Photosphere memory and the largest texture a Quest accepts through this
  renderer; the 43 MB and 170 MB figures are arithmetic.
- Whether a splat asset can be loaded without being drawn, and what a hidden
  scene costs per frame while the visitor is at home.
- Any splat home at all.
- The image sizes in kB: estimates.
- Quest 3 resolution (25 pixels per degree) and focal distance: from public
  descriptions.
- Hands: read from the code path (`selectstart` from a pinch, the hand's
  target ray); the feel of pinching 3.4° targets at 1.6 m is not known.

**To check on the Quest before building further** (plan T1 exists for this):

1. Enter VR from the welcome screen into the gradient with the title panel.
   Does the session start cleanly with no scene? Is the frame rate the
   display's?
2. Legibility at 1.6 m of 20, 22, 24 and 26 mrad text, standing and seated.
   Answered on a Quest 3, 2026-12-03: 20 mrad is legible; the floor is 20 mrad
   (section 5 sizes were corrected in T5a). Seated is still to be tried.
3. The panel's size and height: is 46° × 42° too much; is the footer too low?
4. Pointing: controllers and hands on 0.10 m controls at 1.6 m.
5. Then, with T3 (which needs only a scene, not the home): the loading
   card's follow rule, by changing scenes, turning and walking during a
   throttled load.
6. Before any stereo card is drawn (T13): the L and R test picture, to see
   that each eye gets its own half on the Quest's real renderer path.

## 13. Awkward

Things in the present code or platform that the design has to work around.

- **One `hud`, three jobs.** The wrist menu, the reader and the loading panel
  share one group and one placement function with a `hudMount` state; the
  loading fault lives in that sharing. The home panel and the loading card
  should get their own group and a placement written for them, not two more
  branches in `positionHud`.
- **Everything is rebuilt on every change** (`refreshHud`). Fine for a menu,
  wrong for a progress bar that #24 will update many times a second.
- **`createWristPanel` is one size.** Width, height and margins are module
  constants. The home panel reuses its drawing functions (`addSurface`,
  `button`, `galleryCard`, `text`, `rounded`, `loadThumbnail`), which need
  the panel's size passed in.
- **`homeVisible` means "draw nothing"** in the page and will mean "draw the
  home" in a session. The page's `started` state and the runtime's session
  state are owned by different files and must be kept in step through
  callbacks (`onWristHome` today).
- **The runtime does not know the tour until a scene is loaded**
  (`rt.project` is set in `load` and `visit`). The home needs it at once.
- **No keyboard in an immersive session**, hence no search.
- **No way to save a generated image** from the Studio's renderer, hence a
  new handler, or stereo previews inside `tour.json` at the cost of every
  visitor's first download.
- **Thumbnails are 320 px.** That is just enough for a 14° card and soft on
  the one-scene card when there is no stereo pair. Not changed here.
- **Panoramas have no size limit** and are not scaled down.
- **The stick has two meanings at home**: turn the view, or change page when
  the ray is on the cards. The reader already works this way for scrolling.
- **The measured cost of splats on the headset** makes the "lightweight
  splat" kind the one part of #20 that cannot be promised.
- **The thumbnail capture is tied to arriving at a view**, so stereo previews
  for existing scenes need the author to retake thumbnails (decision 6).
- **Home keeps the scene ready** in the page today. In VR that is only free
  if a hidden scene costs nothing per frame; if it does, Home must unload it
  and "Back to {scene}" becomes a reload.
- **Multiview hides per-eye layers.** The obvious way to give each eye its
  own picture, three's layers 1 and 2, is skipped when both eyes are drawn in
  one pass, which is the path a Quest is expected to take. Stereo cards need
  a small node material instead, and the emulated headset cannot test the
  multiview half of it.
- **The emulated headset has controllers only**: no hands, no multiview, and
  it hands a session to the renderer directly instead of through
  `requestSession`. Plan "Working in this repository" says what that means
  for each task.
- **The view description label** (`descriptionLabel`) is copied to the head
  every frame: the opposite fault to #22. Out of scope, same family.

## Owner review (3 December 2026)

The owner approved the mockup and every recommendation in "Decisions for the
owner", with one change:

- **Decision 1, the small-splat home: offer it untested.** The splat kind is
  built and offered with the gradient and the photo, not held back until it
  has been measured on a Quest. The plan's splat task is therefore part of
  the first build. It keeps the size limit and the fallback to the gradient
  when the splat is slow or fails, and the Quest measurement is still made
  and recorded, as information for authors, not as a gate.

Where the text above says the splat home waits for a measurement, this
section wins.
