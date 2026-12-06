# Cloudflare destination: implementation plan

Tasks for the design in `specs/publishing/cloudflare/README.md` (section numbers below refer to it unless "main" is said, which means `specs/publishing/README.md`). They replace "Later, under issue #2: Cloudflare" (CF1 to CF4) at the end of `specs/publishing/plan.md`. Each task is sized for one worker and can be posted as it stands. Read README sections 3, 5 and 8 and open `mockup.html` before starting any of them.

## Order and risk

```
CF1 Trial on the owner's account (trial.md) ─────────────────────────────────────────────┐ decides 4.3, CF5's path, CF6's keys
                                                                                          ▼
A (contract) ─┬─▶ CF2 Connection, token, notice [HIGH] ─┬─▶ CF5 Web address host [HIGH] ─┬─▶ CF7 Destination module [HIGH] ─┬─▶ CF8 Versions, put back [HIGH]
B (record) ───┤   CF3 API client and stand-in [HIGH] ───┤   CF6 Storage [HIGH] ─────────┘                                   ├─▶ CF10 Management view [HIGH]
C (version) ──┤   CF4 Site listing and hash cache ──────┘                                                                    ├─▶ CF11 Scene paths that never change
D (orchestr.) ┘                                                                                                               └─▶ CF12 Own address
G (panel) ───────▶ CF9 Guided setup and panel states (against the stand-in; real bridge when CF7 lands)
CF7 + CF8 + CF9 + CF10 ─▶ CF13 Wording, documents, checks ─▶ CF14 Release gate on a real account
Optional after decision 2: CF12b Pages host for a CNAME subdomain
```

- **What runs in parallel.** CF2, CF3 and CF4 have no dependency on each other and start together once A, B and D's orchestrator exist. CF5 and CF6 run in parallel after CF3. CF9 needs only A and G and runs alongside everything from CF2 on, against the stand-in. CF8, CF10, CF11 and CF12 run in parallel after CF7.
- **What the main plan must have delivered.** A (contract, wording file, stand-in bridge), B (`places.cloudflare`), C (`readSiteVersion` accepting the recorded Cloudflare address), D (the orchestrator, offering the built site as a listing without copying scene files), F (the shape of `versions`/`rollback`), G (the panel rendering a destination it has no code for). Not needed: E (folders), L, P, and the "website folder kept as a Git repository" part of D and F.
- **CF1 comes first** where possible. Every task below states what it does if CF1 went the other way.
- **HIGH** = handles the Cloudflare credential, or deletes or changes anything on the author's Cloudflare account. These tasks list tests that must exist and pass before merge; a reviewer other than the author of the task checks those tests, by name, in the pull request.

## For every task

- The common checks before handing over: `npx tsc --noEmit`; `npx vite build`; `node --test tests/*.test.mjs`.
- **Tests first, against stand-ins.** Every task that talks to Cloudflare writes its tests against the stand-in of CF3 (a local HTTPS server that imitates the API calls, the asset upload, the S3 interface and a tour's address) before the code. No test, check script or CI job ever contacts Cloudflare. Only CF1 and CF14 use a real account, by hand.
- Every string a person reads comes from README section 6 through `src/publish-wording.ts`.
- Never log, store, return to the renderer or put in a problem's `technical` text: the token, any session or completion token, an S3 signature or secret. Every task that touches requests includes a test that greps everything it wrote (logs, records, problems, staged files) for a planted token.
- Studio never creates, changes or deletes anything on Cloudflare that does not carry its marks (README 2.10), except creating new things the author asked for by name.
- Studio's part ends at Cloudflare: no task adds instructions for, an address of, or a request to the author's own server.
- Keep tokens, test accounts and trial results with private data out of Git.

---

## CF1. The trial

**Risk:** none to the code; it uses the owner's account, with him present. **Depends on:** nothing.

**Objective.** Run `trial.md` in one sitting and record its results sheet.

**Acceptance.** Every row of the sheet filled; everything created deleted (step 14); results committed to `specs/publishing/cloudflare/trial-results.md` with no domain, account name, account ID, `workers.dev` name or tour name in them (a reviewer reads it for this); README sections 2.8, 9.1 and 12.1 updated with what was measured, and decisions 1 and 2 put to the owner with the results.

---

## CF2. Connection, token and notice  [HIGH: credentials]

**Depends on:** A, B. **Parallel with:** CF3, CF4, CF9.

**Objective.** Connect Studio to one Cloudflare account with a pasted token, keep the token safely on this computer, and show the notice once per account connection (README 2.4, 5.2, 5.7, 7, 8).

**Files in scope.**
- New `desktop/cloudflare/credentials.cjs`: `save(userData, {token, accountId, accountName, tokenId, kind})` encrypting the token with Electron `safeStorage` into `<userData>/cloudflare-credentials.bin` (atomic write); `load`, `forget`; `acknowledgeNotice(accountId)`, `noticeAcknowledged(accountId)`; in-memory only, with a flag, when `safeStorage.isEncryptionAvailable()` is false.
- New `desktop/cloudflare/connect.cjs`: `tokenLinks()` (the account and user template addresses of README 2.4, built from one permission list); `connect(token)`: verify through `/user/tokens/verify`, then `/accounts/{a}/tokens/verify`; list accounts; check the three permissions by one harmless read each; return `{account, kind, lacks:[…]}`.
- New `desktop/cloudflare/redact.cjs`: one function used by every Cloudflare module and by the orchestrator's problem mapping.
- `desktop/main.cjs`, `desktop/preload.cjs`: `publish:connect-service`, `publish:disconnect-service`, `publish:acknowledge-notice`, `publish:open-licence` (opens the shipped `LICENSE`). No bridge call returns the token.
- New `tests/cloudflare-credentials.test.mjs`.

**Out of scope.** OAuth (decision 3). Any call that creates something.

**Acceptance.**
- A pasted user token and a pasted account token both connect against the stand-in; a revoked one gives K11; one lacking R2 gives K12 naming "use storage"; several accounts give K13's list.
- The token is in `cloudflare-credentials.bin` encrypted, and nowhere else: a planted token is absent from the project folder, the publishing record, `userData` except that file, staging, every log line, every problem's `technical`, and every IPC message to the renderer (test with a recording bridge).
- Disconnect deletes the file and the notice acknowledgement for that account; connecting again shows the notice.
- A Global API Key pasted in place of a token is refused with K11.
- Requests carrying the token go only to `api.cloudflare.com` (and, in CF6, the account's R2 host); a redirect to any other host is refused without following it.

**Tests that must exist before merge.** Save/load round trip; file absent after forget; in-memory mode when encryption is unavailable (inject); planted-token grep across all outputs of a full connect; redaction of `cfut_…`, `Authorization` headers, JWTs, S3 signatures, and a 40-character token without prefix; redirect refusal; notice acknowledged per account ID, cleared on disconnect.

**If CF1 went the other way.** If the account token link failed for the owner, `tokenLinks()` leads with the user link; nothing else changes.

---

## CF3. Cloudflare API client and stand-in  [HIGH: every remote write passes through it]

**Depends on:** CF2's redaction module (or a stub of it). **Parallel with:** CF2, CF4.

**Objective.** One small client for the calls of README 3.3, 2.12 and 5.6, with retries, waits and redaction, and one stand-in that imitates them for every other task's tests.

**Files in scope.**
- New `desktop/cloudflare/api.cjs`: `request(method, route, {body, form, bearer, signal})` over Node's `fetch`; waits on 429 using `retry-after`, up to five tries on 5xx with 1, 2, 4, 8, 16 seconds (README 2.2); reports a wait longer than five minutes as `rate-limited`; refuses redirects; maps Cloudflare's errors to problem codes (`no-permission`, `place-gone`, `too-many-files`, `too-many-workers`, `storage-off`, `no-answer`, `unexpected` with Cloudflare's message as `service-says`).
- New `desktop/cloudflare/s3.cjs`: AWS Signature Version 4 for R2 (`region auto`, path-style), `head`, `put`, multipart (create, part with `Content-MD5`, complete with `If-None-Match: *`, list parts, abort), `listV2`, `deleteObjects`. Keys from the token: ID and SHA-256 of the value (README 2.4).
- New `tests/stand-in/cloudflare.mjs`: an HTTPS server with a self-signed certificate trusted by the tests only, holding accounts, Workers (versions, deployments, tags, subdomain flags, domains), the asset upload session and buckets, R2 buckets and objects; switches to make it answer 401, 403, 404, 429 with `retry-after`, 5xx, slow, or cut the connection mid-body; and a "tour address" serving the deployed version's files.
- New `tests/cloudflare-api.test.mjs`, `tests/cloudflare-s3.test.mjs`.

**Acceptance.**
- The signer reproduces the published AWS S3 example signature (GET with `Range`) and the stand-in verifies every signed request.
- 429 with `retry-after: 3` waits three seconds (fake timers) and continues; repeated 5xx gives `no-answer` after five tries; nothing is retried after a 4xx other than 429.
- No call can be made to a host other than the API host, the account's R2 host and (for verification only) the recorded tour addresses.

**Tests that must exist before merge.** Signature vector; every error mapping; retry and wait timing; redirect refusal; planted-token grep over every error path; the stand-in's own tests for each switch.

---

## CF4. Site listing and hash cache

**Risk:** MEDIUM (reads every published file; writes a cache). **Depends on:** C, D's orchestrator. **Parallel with:** CF2, CF3.

**Objective.** The built site as a listing (published path, source file, size, time, content type), without copying scene files, with hashes computed only for files whose size or time changed (README 3.4; main plan "Publishing speed").

**Files in scope.** `desktop/publish-run.cjs` (offer `listing()` beside the staged build); new `desktop/cloudflare/hash-cache.cjs` (`<userData>/publish-cache/<siteId>.json`; hashing in a worker thread, streaming, SHA-256 of base64 plus extension, first 32 hex characters [README 2.2]); content types from `desktop/server.cjs`'s table; new `tests/cloudflare-listing.test.mjs`.

**Acceptance.**
- A tour of 2,000 files is listed with every published path; scene folders and collision pairs point at the project's own files (no copy in staging).
- A second listing with no change reads no file (assert with an `fs` spy); after changing one bubble's text, exactly `config/tour.json` and `config/site-publication.json` are re-hashed.
- The launcher, the publishing record and anything the upload audit flags are absent from the listing.
- A deleted cache costs one full read and nothing else.

**If CF1 went the other way** (website files cannot carry the tour): the listing gains a `storage` mark per file decided by README 4.3's rule; the cache is unchanged.

---

## CF5. The web address host: Workers static assets  [HIGH: creates and changes Workers]

**Depends on:** CF3, CF4. **Parallel with:** CF6.

**Objective.** Send a listing to one Worker and make it the live version, sending only what Cloudflare lacks (README 2.2, 3.3). Kept behind one seam (`host.upload(listing, record, progress, signal)` → `{versionId}`, `host.deploy(versionId)`, `host.status`, `host.versions`, `host.remove`) so a Pages host (CF12b) is one more module.

**Files in scope.** New `desktop/cloudflare/workers-host.cjs`; new `tests/cloudflare-workers-host.test.mjs`.

**Behaviour.**
- Upload session with the full manifest; buckets three at a time; a session older than 55 minutes is renewed silently with a new manifest, which asks only for what is still missing.
- First publish: create the Worker with tags `3dgs-studio` and `site-<siteId>`, assets settings (`html_handling: auto-trailing-slash`, `not_found_handling: none`, the `_headers` text of README 9.2), a message with the revision; then `workers.dev` on, previews off; create the account's `workers.dev` name only if it has none and the author has chosen one.
- Later publishes: make the version, then deploy it (two calls, README 2.2).
- Refuses to upload to a name whose Worker lacks this tour's tags (`holds-something-else`), and to a Studio tour with a different `siteId` without the main design's named confirmation.
- Preflight counts files against the plan's limit (20,000; 100,000 once Cloudflare has accepted more) and Workers against 100/500 on first publish.

**Acceptance.**
- Against the stand-in: first publish of a 2,000-file listing creates one tagged Worker and serves it; republish after a one-line change sends one bucket with two files; republish with no change sends nothing and makes no version ("nothing had changed").
- Stop during upload leaves the live version unchanged; the next publish sends only what is missing.
- A Worker named as requested but without Studio's tags is never changed (assert no write call reaches it).

**Tests that must exist before merge.** The three publishes above; session renewal (fake clock); Stop at each step; refusal on untagged and other-tour Workers; 429 mid-upload; 20,001 files on a free-plan stand-in refused before any upload; planted-token grep.

**If CF1 went the other way.** Step 5 refused an upload with no code: every version carries the one-line module (a constant in this file). Step 6 failed and step 7 worked: this task becomes "run Wrangler 4 as a child process with `CLOUDFLARE_API_TOKEN` in its environment only", bundling Wrangler and its platform binaries with Studio (README 2.2: MIT OR Apache-2.0; Node 22.12 or newer), with the same seam and the same tests, and progress read from its output.

---

## CF6. Storage: R2  [HIGH: creates buckets, deletes objects]

**Depends on:** CF3, CF4. **Parallel with:** CF5.

**Objective.** Files over 25 MiB in one bucket per tour, served by the tour's Worker under `/_big/<hash>/<name>`, uploaded once, and cleaned up only when no kept version uses them (README 2.3, 2.6, 3.2, 3.6).

**Files in scope.** New `desktop/cloudflare/storage.cjs` (bucket `<name>-files` created only when needed; `studio/marker.json`; `studio/index.json`; upload by `HEAD` then multipart in 32 MiB parts, four at a time, resumable from `ListParts`; clean-up), new `desktop/cloudflare/big-file-worker.js` (the thirty-line module: `GET`/`HEAD` only, `/_big/` only, range answers, `ETag`, `Cache-Control: public, max-age=31536000, immutable`), the published-config rewrite of `sceneUrls`/`objectSog` for moved files; new `tests/cloudflare-storage.test.mjs`.

**Acceptance.**
- A tour with one 1.5 GB archive: bucket created and marked; the archive uploaded in parts; the published configuration points at `./_big/<hash>/<name>`; the stand-in tour address answers it with 200, and `Range: bytes=0-0` with 206.
- Publishing again sends no part (`HEAD` finds it). An interrupted multipart upload resumes from the parts already there.
- Storage off: preflight returns `storage-off` (K31) before anything is sent.
- **Clean-up** deletes an object only when it is under `big/`, is absent from every version in `studio/index.json`'s newest ten, and has been unused for at least seven days; it never deletes `studio/`, never deletes in a bucket whose marker names another `siteId`, and never lists a bucket it did not create.

**Tests that must exist before merge.** Each clean-up rule with a counter-example (object used by version 10 kept; object used only by version 11 and unused eight days deleted; unused six days kept; object outside `big/` kept; bucket with a foreign marker untouched); resume after a cut connection at a part boundary and mid-part; conditional completion refusing an overwrite; the Worker module's own tests under a minimal fetch-handler harness (range forms `bytes=a-b`, `a-`, `-n`; HEAD; 404 outside `/_big/`; never serves `studio/`); planted-token grep.

**If CF1 went the other way.** Step 9: S3 keys do not derive from the token: large files use the REST object upload (capped at 300 MiB per file in Wrangler's experience; above that the tour is refused with a new problem) until the owner decides between that cap and asking for R2 keys as a second paste. Step 6 failed: README 4.3's rule sends scene folders here too, the `big/` prefix becomes `s/<fingerprint>/`, and the module answers those paths; the tests gain the scene-folder case and a test that a visit's requests stay within the expected count.

---

## CF7. The destination module  [HIGH]

**Depends on:** CF2, CF5, CF6, and A, B, C, D. **Parallel with:** CF9.

**Objective.** `desktop/publish-methods/cloudflare.cjs` behind the main design's contract 5.13, as README 3.8 maps it: `describe`, `checkSetup` (name: free / holds this tour / holds something else / not allowed; the account's address name), `status`, `preflight` (all problems at once), `upload` (storage, then website files), `verify` (README 3.5's list, read with C's `readSiteVersion` from the recorded address only), `attach` (from the tour's link: read its version file, find the Worker by `siteId` among Studio's tagged Workers), `forget`. Makes the tile `available`.

**Files in scope.** `desktop/publish-methods/cloudflare.cjs`, `desktop/publish-methods/index.cjs` (register), `desktop/publish-record.cjs` (`places.cloudflare` fields of README 7), `desktop/main.cjs`, `desktop/preload.cjs`; new `tests/publish-cloudflare.test.mjs`.

**Acceptance.**
- One `publishNow({destination:'cloudflare', setup:{name}})` from a never-published project ends `in-sync` against the stand-in with the record written (no secret in it), the link row carrying the address, and the version file showing the revision.
- Every row of README 5.4 is produced by its cause with its code and wording key.
- On a second computer (a second `userData`), the state is `not-set-up-here` until connected; after connecting, `in-sync` with nothing downloaded.
- Attach from a link finds the right tour and refuses a link to another account's tour (`place-gone`).
- With no network, `status` returns the last known state without throwing and without a request.

**Tests that must exist before merge.** The first publish; update; no-change; every failure row; two computers; attach found / other tour / not Studio's; `verify` pending then done (the stand-in switches late); offline status; record privacy (no token, no path outside the project, no account name in the published site).

---

## CF8. Versions, put back, earlier versions  [HIGH: deletes versions and storage]

**Depends on:** CF7, F's contract shape.

**Objective.** README 3.6: list the newest ten Studio versions with date and source; put one back by deploying it; "updated from somewhere else"; delete earlier versions on request (5.6) with their storage files.

**Files in scope.** `desktop/publish-methods/cloudflare.cjs` (`versions`, `rollback`), `desktop/cloudflare/workers-host.cjs` (`deleteVersions`), `desktop/cloudflare/storage.cjs` (index update on put back and deletion); new `tests/publish-cloudflare-versions.test.mjs`.

**Acceptance.**
- After three publishes, put back the first: the stand-in's live version is the first; nothing was uploaded; status `earlier-published`; the list still has three entries.
- After a put back, every `/_big/` file the live version names is still in the bucket.
- A version deployed from elsewhere (stand-in switch) gives `updated-elsewhere`.
- **Delete earlier versions** deletes only versions of this tagged Worker other than the live one, then only storage objects no remaining version uses; it refuses to run while a publish is running.

**Tests that must exist before merge.** Put back count and content; storage consistency after put back across a clean-up; updated elsewhere; delete-versions leaves the live version and its files byte-for-byte; delete-versions on a Worker without this tour's tags makes no call; interrupted deletion (failure injected after half the versions) leaves a consistent index and is completed by the next run.

---

## CF9. Guided setup and the panel's Cloudflare states

**Risk:** MEDIUM (UI only; stores the notice acknowledgement through CF2). **Depends on:** A, G. Runs against the stand-in bridge from the start; switched to the real one when CF7 lands.

**Objective.** README 5.2, 5.3, 5.5 and 5.7 in the panel: connect, the notice, the guided setup ending on one recommendation with its reason and cost and the comparison, the name, progress, every state and failure of 5.3 and 5.4.

**Files in scope.** `src/publish-panel.tsx` (Cloudflare pieces only where the generic panel cannot render them: the recommendation card, the comparison table, the notice), new `src/cloudflare-recommend.ts` (a pure function: tour facts + answers → one of README 5.5's five cards, with cost; no network), `src/publish-wording.ts` (K1 to K56), `scripts/publish-panel-check.mjs` (every Cloudflare state screenshotted); new `tests/cloudflare-recommend.test.mjs`.

**Acceptance.**
- `recommend()` returns README 5.5's card for each row of its table and for the three example tours of README 10 (A and B: free, $0; C: paid, $5); question 2 is asked only over 20,000 files; question 1 once per account.
- The notice appears after a token is accepted and before any create call is possible (the stand-in bridge records that no create call was made before `acknowledge-notice`); **Read the licence** calls `publish:open-licence`; the notice appears once per account and again after disconnect.
- Every state in `mockup.html` renders from the stand-in with the wording of README 6, exactly one main button where the table has one.
- No string mentions Workers, R2, bucket, deploy or static assets outside Technical details (task A's wording test extended).

**Tests that must exist before merge.** `recommend()` table-driven over README 5.5 and 10; wording keys present and used; the "no create before notice" assertion.

---

## CF10. Your tours on Cloudflare: the management view  [HIGH: takes down and deletes remote data]

**Depends on:** CF7, CF8; its UI part on CF9.

**Objective.** README 5.6: the list of every tour Studio published to the account, the account line and the estimate, **Take down / Put it back online**, **Delete earlier versions** (CF8), **Delete completely**, and **Stop paying**.

**Files in scope.** New `desktop/cloudflare/inventory.cjs` (`list()` through the `tags` filter, then marks 2 and 3 checked; sizes from each tour's version file and bucket; R2 account metrics; Worker count), `remove(name, {how})` in `desktop/publish-methods/cloudflare.cjs`, new `src/cloudflare-tours.tsx`, new `src/cloudflare-estimate.ts` (pure: inventory → per-tour and account estimate with README 10's prices as constants dated 3 December 2026), `desktop/main.cjs`, `desktop/preload.cjs` (`publish:list-cloudflare-tours`, `publish:remove`); new `tests/cloudflare-inventory.test.mjs`, `tests/cloudflare-estimate.test.mjs`.

**Acceptance.**
- With the stand-in holding three Studio tours, two Workers of other software and one Worker with a forged `3dgs-studio` tag but no matching version file: the view lists exactly the three.
- **Take down** switches `workers.dev` off and detaches own addresses, nothing else; **Put it back online** reverses it.
- **Delete completely** requires the typed name; deletes the Worker, empties and deletes its bucket; leaves every other Worker and bucket untouched; the project on disk is unchanged; the publishing record of the open project changes to "never published" for Cloudflare.
- **Stop paying** lists what needs the paid plan and storage beyond 10 GB; its suggestions, once confirmed, run through the same calls as the single actions; its last screen names the dashboard paths of K56 and makes no billing call.
- The estimate for README 10's tours matches its table; the assumptions line is always shown with it.

**Tests that must exist before merge.** The listing filter with foreign, forged and half-marked Workers; each action calling only the endpoints it should (recording stand-in) on only the tagged Worker and its marked bucket; typed-name confirmation enforced in the main process, not only in the UI; deletion interrupted half-way and completed by a second run; a bucket whose marker names another tour is never emptied; no billing endpoint is ever called (assert); the estimate table.

---

## CF11. Scene paths that never change

**Risk:** MEDIUM (changes published paths). **Depends on:** CF7.

**Objective.** README 9.2: publish each scene folder and collision pair under `_s/<fingerprint>/…`, point the published `sceneUrls`/collider entries there, and send `Cache-Control: public, max-age=31536000, immutable` for `/_s/*`, so a returning visitor makes no request for scene files.

**Acceptance.** The published configuration loads in the viewer from the stand-in address (render check); an unchanged scene keeps its path across publishes; a changed scene gets a new one and the previous one stays in the version's file list for mid-visit visitors (README 3.6) unless the file limit is near.

**Tests that must exist before merge.** Path stability; header text; file-limit trimming order.

---

## CF12. Own address on a domain that is on Cloudflare

**Risk:** MEDIUM (attaches a hostname; Cloudflare creates a DNS record). **Depends on:** CF7.

**Objective.** README 5.3's own-address dialog: attach `<hostname>` to the tour's Worker (Attach Worker Domain), show K25 until Cloudflare serves it, K26/K27 for refusals; detach on take down and delete.

**Acceptance.** Against the stand-in: attach, pending, ready; a hostname in a zone not in the account gives K26; one already used gives K27; delete detaches and the dialog states that the certificate stays (README 8).

**If the release gate shows the token needs a zone permission to attach**, the token link gains it and K12 names it.

**Status (5 December 2026, issue #51): built against the stand-in; attach tried on the owner's account.** On 5 December 2026 (evening) the owner attached an own address on a zone active in his account with his existing token made by Studio 1.27.0 (the three account permissions, no zone permission): it succeeded, the address became ready and served the tour, and the dialog showed "Adding {hostname} in Cloudflare…". So the token link asks for no zone permission and K12 names none for own addresses; a 403 on attach or detach is said generically (K71) with Cloudflare's answer under Technical details. Not yet reported from a real account: Change…, Remove…, the refusals for a domain not in the account and an address in use, take down and put back online, and Change the name… end to end. Details in README section 16.

---

## CF12b. Optional, after decision 2: Pages host for a subdomain by CNAME

Only if the owner chooses it after trial step 12. A second host behind CF5's seam using the Pages direct-upload endpoints (README 2.1), its own address added through `POST …/pages/projects/{project}/domains`, and the dialog telling the author the one CNAME record to add at their provider. Its token needs the Pages permission. Same tests as CF5 and CF12, against a Pages part of the stand-in.

---

## CF13. Wording, documents and checks

**Risk:** LOW. **Depends on:** CF7 to CF10.

**Objective.** README section 11's edits to the main README, main plan and main mockup; Publishing help's Cloudflare paragraph; `HOSTING.md`'s Cloudflare note; `RELEASE_NOTES.md`; `MANUAL_TESTS.md` gains README 5.4's failures to provoke by hand.

**Acceptance.** No string in `src/` outside the wording file mentions Cloudflare's product names; the main design's 5.10 is a pointer; the main mockup's Cloudflare states link to this mockup.

---

## CF14. Release gate on a real account

**Risk:** none to the code. **Depends on:** CF13. Run on Windows with the packaged build, by an engineer, on a Cloudflare account made for testing (not the owner's), plus one domain on Cloudflare in that account for the own-address steps. Results in `TEST_RESULTS.md`, with no account details.

1. Connect with the account token link; the notice appears once; **Read the licence** opens it.
2. Guided setup for tour A (free), B (free) and C (paid plan needed): the cards match README 5.5; on a free account, C stops at K33 before sending.
3. Publish B. Time it. The address opens on desktop, on a phone and in Quest Browser.
4. Change one bubble; **Publish changes** sends two small files and takes under fifteen seconds.
5. Put back; **Publish my project**.
6. A tour with a 1.5 GB archive: storage off gives K31; switch it on; publish; the archive loads in the viewer.
7. Second computer (second Windows user): "Online, but not connected on this computer" → connect → publish.
8. Own address on the test domain: attach, pending, ready, opens.
9. Management view: lists exactly the Studio tours (create one Worker by hand in the dashboard first: it must not appear); take down and put back online; delete earlier versions; **Delete completely** one tour and check in the dashboard that its Worker and bucket are gone and the hand-made Worker is untouched.
10. **Stop paying** on the paid test account: suggestions, then the dashboard paths; cancel there by hand and record what Cloudflare then does to a Worker over 20,000 files (README 12.1 does not know).
11. Disconnect; the token file is gone; delete the token in the dashboard; Studio shows K24 on the next open.
12. Interrupt the network during step 3's upload; **Continue upload** sends only the rest.
13. Search all of Studio's logs and the project folder for the token's first eight characters: nothing.

Pass = every step behaves as README 5 and 6 say, nothing outside Studio's marks was touched, and step 13 finds nothing.

---

## If the trial goes the other way, question by question

| Open question (README 2.8) | If the answer is the unexpected one | Tasks that change |
| --- | --- | --- |
| Website files carry a multi-gigabyte tour (step 6) | Scene folders go to storage served by the Worker (README 4.3); free tours then have a visit ceiling of about 250 a day, which the guided setup must state | CF4 (storage mark), CF6 (scene folders), CF9 (cards and costs), CF10 (estimate counts requests) |
| An upload with no code is accepted (step 5) | Every tour carries a one-line module | CF5 only |
| The hash is a name only (step 5) | Nothing changes; if Cloudflare recomputes it, CF4 uses Cloudflare's function | CF4 |
| The API upload works (step 6) or only Wrangler does (step 7) | Wrangler bundled and driven as a child process | CF5 |
| S3 keys derive from the pasted token (step 9) | REST uploads with a size cap, or a second paste | CF2, CF6 |
| Compression and HTTP/3 on `workers.dev` (step 8) | The comparison's own-address row says what it adds | CF9 wording |
| Safari audio over website files (step 8) | Media paths get a Worker route with range answers | CF5, CF6 (module) |
| Cloudflare faster than the present host (step 10) | The tile's sentence loses "fast"; nothing else | CF13 |
| Annotations read back (step 11) | The version list shows dates only on another computer | CF8 |
| A CNAME subdomain is wanted (step 12) | CF12b is scheduled | CF12b |
