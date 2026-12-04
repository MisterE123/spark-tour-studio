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
| Save as | ring + "Saving a copy of the project…" | "Copying the project to its new folder · 3 of 120 files" (was nothing for minutes) | "Project ready." | sentence | disabled | desktop/project-copy.cjs |
| Autosave | nothing (silent by design) | — | "Autosaved." replaces an earlier failure (it used to stay) | "Autosave failed: <sentence>" | — | settled() |
| Scene load in the editor | cover card: name, phase, bar | phase + bar | card goes | Scene unavailable card with Retry/Replace; an address that gives a web page says so (was "Unexpected token '<'…") | Collision, View and Bubble tabs say once why placing and framing are off; disabled menu entries and mode buttons say why | hostedSceneFailure, sceneWait, menu `why` |
| Import queue (SOG, zip, .sog, PLY) | row says "Waits for the imports before it." / ring + "Starting the import…" (was an empty line); states read waiting / importing / imported (were queued / running / completed) | progress line; a PLY copied from another drive shows its % (was none) | "imported" | job error as a sentence + Retry/Dismiss | queue runs in the background; Publish and menu entries say why they wait | dead "RAD" button removed |
| Replace scene files | PLY dialog → queue | queue row, scene row "%" | "Scene re-imported…" | job error | other scenes stay editable | — |
| Collision generation | status-bar button with phase | phase | collision shown | sentence in panel | can leave the tab | — |
| Capture viewpoint / thumbnails | immediate | — | new view selected | — | — | — |
| Place bubble | "Click the scene to place a bubble." | same | "Bubble placed…" (the hint used to stay) | — | — | placeBubbleHint |
| Background (panorama, splat) | — | — | "Background ready." replaces an earlier failure | "Background: <sentence>" | — | settled() |
| Tour history: open | ring + "Finding Git and reading the tour history…" (was bare "Finding Git…") | same | panel | alert with sentence | — | LoadingLine |
| Tour history: save version, compare, restore, back up, sign in | ring + what runs (was "Working…") | desktop progress | notice | sentence (was raw) | controls disabled | LoadingLine + labels |
| Tour history: GitHub account | ring + "Checking whether you are signed in to GitHub…" (was bare text) | same | signed-in line | sentence | — | LoadingLine |
| Validate project | ring + "Checking the project's scenes, links and files…" (was nothing) | same | dialog | sentence | menu item disabled while busy (was enabled and did nothing) | run label |
| Performance presets import / export | native dialog | — | "Preset file saved." | sentence (was raw) | — | problemText; disabled buttons say why |
| Assets: first read of sizes | ring + "Reading file sizes…" in the list, the Asset inspector and the Scene files line (were a refresh icon and bare "…") | same | sizes | "couldn't read" + Try again; the inspector leaves the row out | list usable | LoadingRing; no "0 of 0 assets" |
| Assets: Add files, Replace, Delete | ring + "Adding the chosen files to the project…" / "Moving the files to the Recycle Bin…" (A61, A62; was a ring-less ◌) | same | A47 / A49 | sentence | — | run label through the import transaction |
| Scenes / Views / Bubbles lists | — | — | "3 of 5 views" (was "1 of 1 scenes", "0 of 0 views") | — | — | shownOf, hidden when empty |
| Publish button ✓ "Up to date" | none until compared | — | ✓ after comparing the tour as it is now | — | an edit removes the ✓ (was kept from the last comparison) | re-compared 1.5 s after edits |
| Object inspector (3D object) | ring + "Loading 3D object…" (was a clock icon) | same | object | sentence + Retry | Close | LoadingLine |
| Visitor viewer: 3D viewer start | ring + "Preparing 3D viewer…" (was text only) | same | Enter tour enabled | sentence + Retry | — | LoadingLine |
| Visitor viewer: settings | ring + "Loading tour settings…" | — | controls | — | — | LoadingLine |
| Visitor viewer: scene loading, VR entry | cover card with phase and bar; "Starting VR…" on the button | same | scene | sentence | — | none needed |
| Scene on the web (New scene, Replace) | ring + "Checking the address…" (was text only) | same | scene added | problem sentence | Esc cancels | LoadingRing |
| Status log | — | — | "[1 earlier log entry omitted]" (was "1 … entries") | — | — | shared/status-log.mjs |
| Help › Distribution | — | — | Cloudflare offered (said "coming later") | — | — | src/editor-help.tsx |

## Checks

- tests/state-words.test.mjs: problemText, countOf / shownOf, unfilledText.
- tests/project-copy.test.mjs, tests/sogs-converter-policy.test.mjs (copy progress), tests/status-log.test.mjs (singular).
- scripts/editor-panel-status-check.mjs: Tour history rings and labels, no GitHub buttons without GitHub support,
  Validate project and Save in the status bar, a failure's sentence, autosave failure cleared, Publish ✓ after edits.
- scripts/editor-states-check.mjs (CI): scene unavailable wording, the placing tabs' note, reasons on disabled
  entries, "3 of 3 scenes", no zero counts, import rows before the first progress report, Publish's reason.
- scripts/asset-manager-check.mjs: rings while reading (list, inspector, scene files line), Add files and Delete labels.
- Every browser check that collects page errors now fails on a `{placeholder}`, `undefined`, `NaN` or `null` on screen.
