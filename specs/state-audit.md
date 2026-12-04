# State audit (before 1.27.0)

What a person sees for each piece of work the editor and the viewer start: (a) on starting, (b) after 5 s or more,
(c) on success, (d) on failure, (e) if they do something else meanwhile. Publishing, Cloudflare and GitHub publishing
are audited separately (src/publish-*, src/cloudflare-*). "Fixed" names the change; "check" the test that keeps it.

## Principles (shared pieces)

- Work with no count shows a turning ring and a sentence: `LoadingLine` / `LoadingRing` (src/loading-line.tsx),
  slower under reduced motion. Never bare "…", "◌" or an empty area.
- A message belongs to the thing it describes and goes with it: the editor's `run(fn, propagate, label)` shows its
  label as the status while the work runs and, unless something newer was said, puts the earlier status back.
- A failure shows the sentence the desktop wrote (`problemText`, src/problem-text.ts), never
  "Error invoking remote method 'x': Error: …", "undefined" or "[object Object]".
- A count agrees with its noun (`countOf`, `shownOf`, src/count-words.ts). An empty list shows its empty sentence,
  not "0 of 0".
- Development builds throw when a `{placeholder}`, `undefined`, `NaN` or `null` reaches the screen
  (src/unfilled-text.ts), so every browser check that collects page errors fails on one.

## Inventory

| Work | (a) start | (b) 5 s+ | (c) success | (d) failure | (e) meanwhile | Finding → fix |
|---|---|---|---|---|---|---|
| New / Open / Open recent project | native dialog; status-bar ring | ring | "Project ready." | sentence (was raw `Error invoking remote method…`) | menus disabled while busy | problemText |
| Save | ring + "Saving the project…" (was a static ◌ only) | same | "Project saved." | sentence | Save disabled | run label |
| Save as | dialog, ring | ring | "Project ready." | sentence | disabled | — |
| Autosave | nothing (silent by design) | — | — | "Autosave failed: <sentence>" | — | problemText |
| Scene load in the editor | cover card: name, phase, bar | phase + bar | card goes | Scene unavailable card with Retry/Replace | switching scene retires the load | none needed |
| Import queue (SOG, zip, .sog, PLY) | job row with state and progress | progress line, history | "imported" | job error + Retry/Dismiss | queue runs in the background | dead "RAD" button removed |
| Replace scene files | PLY dialog → queue | queue row, scene row "%" | "Scene re-imported…" | job error | other scenes stay editable | — |
| Collision generation | status-bar button with phase | phase | collision shown | sentence in panel | can leave the tab | — |
| Capture viewpoint / thumbnails | immediate | — | new view selected | — | — | — |
| Tour history: open | ring + "Finding Git and reading the tour history…" (was bare "Finding Git…") | same | panel | alert with sentence | — | LoadingLine |
| Tour history: save version, compare, restore, back up, sign in | ring + what runs (was "Working…") | desktop progress | notice | sentence (was raw) | controls disabled | LoadingLine + labels |
| Tour history: GitHub account | ring + "Checking whether you are signed in to GitHub…" (was bare text) | same | signed-in line | sentence | — | LoadingLine |
| Validate project | ring + "Checking the project's scenes, links and files…" (was nothing) | same | dialog | sentence | menu item disabled while busy (was enabled and did nothing) | run label |
| Performance presets import / export | native dialog | — | "Preset file saved." | sentence (was raw) | — | problemText; disabled buttons say why |
| Assets: first read of sizes | ring + "Reading file sizes…" (was a refresh icon) | same | sizes | "couldn't read" + Try again | list usable | LoadingRing; no "0 of 0 assets" |
| Scenes / Views / Bubbles lists | — | — | "3 of 5 views" (was "1 of 1 scenes", "0 of 0 views") | — | — | shownOf, hidden when empty |
| Publish button ✓ "Up to date" | none until compared | — | ✓ after comparing the tour as it is now | — | an edit removes the ✓ (was kept from the last comparison) | re-compared 1.5 s after edits |
| Object inspector (3D object) | ring + "Loading 3D object…" (was a clock icon) | same | object | sentence + Retry | Close | LoadingLine |
| Visitor viewer: 3D viewer start | ring + "Preparing 3D viewer…" (was text only) | same | Enter tour enabled | sentence + Retry | — | LoadingLine |
| Visitor viewer: settings | ring + "Loading tour settings…" | — | controls | — | — | LoadingLine |
| Visitor viewer: scene loading, VR entry | cover card with phase and bar; "Starting VR…" on the button | same | scene | sentence | — | none needed |
