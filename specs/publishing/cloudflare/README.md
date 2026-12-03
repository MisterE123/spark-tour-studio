# Publishing to Cloudflare: research and design

Design for GitHub issue #2 ("Cloudflare"), raised to high priority. It replaces section 5.10 of `specs/publishing/README.md` and tasks CF1 to CF4 of `specs/publishing/plan.md`. No application source is changed by this document, no Cloudflare resource was created, and **nothing here has been tried on a real account**: every statement about Cloudflare is either from its documentation, from Wrangler's source, or an inference, and is marked as such. Section 12 lists what is unverified; `trial.md` turns each item into a step.

| File | What it is |
| --- | --- |
| `README.md` | This document: findings, the design, wording, decisions |
| `plan.md` | Build tasks, replacing CF1 to CF4 |
| `trial.md` | The ninety-minute trial on the owner's account, with what each result decides |
| `trial/cf-trial.mjs` | The script the trial runs. Not part of Studio; not run against Cloudflare by its author |
| `mockup.html` | The Cloudflare states of the Publish panel. Open it in a browser; no network |

All Cloudflare pages were read on **3 December 2026**. Section 13 lists each page with its own "last updated" date. `[S12]` in the text points into that list. "Wrangler source" means the `main` branch of `cloudflare/workers-sdk` as read on the same day (Wrangler 4.170.0).

## Contents

1. [Summary for the owner](#1-summary-for-the-owner)
2. [What the research found](#2-what-the-research-found)
3. [The recommended architecture](#3-the-recommended-architecture)
4. [What Studio decides, and what the owner decides](#4-what-studio-decides-and-what-the-owner-decides)
5. [The panel, screen by screen](#5-the-panel-screen-by-screen)
6. [Wording](#6-wording)
7. [What is stored where](#7-what-is-stored-where)
8. [Security and privacy](#8-security-and-privacy)
9. [Speed: issues #25 and #26](#9-speed-issues-25-and-26)
10. [Costs](#10-costs)
11. [What this changes in the existing documents](#11-what-this-changes-in-the-existing-documents)
12. [Not verified, and awkward](#12-not-verified-and-awkward)
13. [Sources](#13-sources)
14. [Decisions for the owner](#14-decisions-for-the-owner)

---

## 1. Summary for the owner

**What you get.** A third destination in the Publish panel. Choose Cloudflare, connect your account once, and Studio leads you through the few choices there are, ending in one recommended setup with its reason and its monthly cost. Press **Publish**. The tour is then served from Cloudflare's network at a link such as `https://harbour-tour.harbour-museum.workers.dev/`. Updating sends only the files that changed; a change to one bubble's text sends two small files. Every publish is kept as a version on Cloudflare, and **Put back** switches to an earlier one in seconds without uploading anything. A second view, **Your tours on Cloudflare**, lists everything Studio has published to the account, what each holds and roughly costs, and lets you take a tour down, delete it, or get back inside the free allowance. Unlike the GitHub destination, this one needs no Git, no website folder on your disk, and no second copy of the tour.

**Your domain.** Its DNS is not on Cloudflare and will not move, so the tour gets a different address. Section 2.5 ranks the ways. In short: start with the address Cloudflare provides, which is free and works at once; if you want your own name on it, the practical way is a second domain kept at Cloudflare just for tours, for the price of a domain a year, on which Studio gives every tour its own address without further work. An address on your present domain through a single DNS record exists only on Cloudflare's older product (Pages); it is described, costed as an extra piece of work, and is an optional step of the trial so you can decide having seen it.

**What you must do once.**

1. Have a Cloudflare account (free).
2. Create an access token for Studio. Studio opens the Cloudflare page with the permissions already filled in; you press two buttons there, copy the token and paste it into Studio.
3. Read a three-sentence notice and press **I understand**: you are setting this up on your own Cloudflare account, and checking the setup, what it makes public and what it costs is yours to do.
4. Only if a tour contains a file larger than 25 MB (a single `.sog` scene or object archive): switch on Cloudflare's storage (R2) in your account, which is a checkout even though there is a free allowance.

**What it costs.** A tour made of streamed scenes, which is what your present tour is, costs nothing at any number of visits, as far as Cloudflare's published prices go. A tour with more than 20,000 files, or more than 100 tours on one account, needs Cloudflare's paid plan at $5 a month. A tour with `.sog` archives uses storage, free up to 10 GB across the account. Paying buys room, not speed. Section 10 has free and paid side by side.

**Would storage (R2) be faster?** No. Files that fit as website files are served from the Cloudflare location nearest the visitor on every plan. Storage sits in one region and reaches that same edge only with a Cloudflare-managed domain and a cache rule, and never for files over 512 MB. Storage is for what cannot be a website file. Section 2.9 has the evidence; the trial measures both on your real tour, because the documentation cannot give timings.

**What it does for speed.** Visitors fetch every file from a Cloudflare location near them instead of from one server. Text files (the viewer's code, the tour's data, scene manifests) are compressed in transit; scene images are already compressed and are sent as they are. Files that never change under their name are marked so that a returning visitor's browser does not ask for them again. Whether first-visit time actually improves, and by how much, is the main thing the trial measures against the present host.

**What is not settled.** Whether Cloudflare accepts a multi-gigabyte tour as plain website files without trouble, how long the first upload takes, and whether the Cloudflare-provided address gets the same protocol and compression as an own domain. If the trial shows website files cannot carry the tour, scene files go into storage instead; the design covers that case and section 4.3 says what changes.

---

## 2. What the research found

The eight questions of the brief, each with its answer, its sources, and what is documented against what is observed or inferred.

### 2.1 Pages or Workers with static assets

**Recommendation: Workers with static assets.**

| | Workers static assets | Pages |
| --- | --- | --- |
| Cloudflare's own direction | New projects should start with Workers; new work goes into Workers; Pages stays supported [S4]. The Pages upload page itself now sends new static sites to Workers [S6] | Supported, no end date published |
| Limit per file | 25 MiB [S2] | 25 MiB [S5] |
| Files per site | 20,000 free, 100,000 paid [S2] | 20,000 free, 100,000 paid with a setting [S5]; the Pages upload page still says 20,000 for Wrangler [S6] (the two Pages pages disagree) |
| Total size | No limit stated [S2] | No limit stated [S5] |
| Upload without Wrangler | A written guide with three calls [S1] | Endpoints appear in the API reference (upload token, check missing, upload, create deployment) with almost no description [S7]; the product page documents only Wrangler and drag and drop [S6] |
| Versions and rollback | Each upload is a version; the newest 100 are always kept, others for 30 days; rollback is a new deployment of an old version [S2] [S36] | Deployments, the newest 100 kept [S5]; rollback endpoint [S7] |
| Preview addresses | Yes [S3] | Yes [S3] |
| Headers and redirects files | `_headers`, `_redirects`, same limits [S2] [S34] | The same [S5] |
| Default address | `<name>.<account subdomain>.workers.dev` [S33] | `<project>.pages.dev` |
| Own address | Only a hostname of a domain that is a zone on Cloudflare [S3] [S31] | Also a subdomain of a domain whose DNS is elsewhere, with one CNAME record at that provider; the apex still needs Cloudflare's nameservers [S46] |
| Files over 25 MiB | An R2 bucket bound to the same Worker, served from the same address [S29] | R2 with a public bucket [S5], or a Pages Function |
| Other | Workers Logs, gradual deployments, serving under a path [S3] | Early Hints without extra work [S3] |

Workers is the choice that will still be right in a year: Cloudflare says so, the upload path is documented in prose, and one Worker can serve both the website files and the few oversized files from one address. Pages wins on exactly one point that matters here, and it is the owner's situation: a subdomain of a domain whose DNS stays elsewhere. The recommendation is still Workers, for three reasons. The owner accepts a different address. A second domain at Cloudflare gives an own name on Workers for the price of a domain, and gives it to every tour at once, where the Pages route needs a DNS record at the other provider for each tour. And building on the product Cloudflare is moving away from, through an upload interface that is listed but not described, is the larger risk. The code keeps the part that talks to the host behind one seam (plan task CF5), so a Pages host can be added as one task if the owner wants that address after seeing it in the trial. That is decision 2 in section 14.

### 2.2 How a desktop application uploads several thousand files

**Recommendation: call the documented direct-upload HTTP API from the Electron main process, with Node's own `fetch`. Do not ship Wrangler.**

Documented [S1] [S9] [S10]:

1. `POST /accounts/{account}/workers/scripts/{name}/assets-upload-session` with a manifest of every file in the new version: path, a 32-character hexadecimal hash, size. The answer holds a token valid for one hour and "buckets": lists of the hashes Cloudflare does not have yet. Files it already has are left out; if it has all of them the token is already the completion token.
2. For each bucket, `POST /accounts/{account}/workers/assets/upload?base64=true` with the session token as bearer, as a multipart form whose field names are the hashes and whose values are the files in base64. Each part's content type is what the file is later served with. The answer to the last bucket carries the completion token, also valid for one hour.
3. `PUT /accounts/{account}/workers/scripts/{name}` with a metadata part naming the completion token (`assets.jwt`) and the asset settings (`assets.config`: `html_handling`, `not_found_handling`, and the text of `_headers` and `_redirects`). This makes a version and deploys it.

So "only what changed" is built into the protocol: Studio always sends the full list, and Cloudflare answers with what is missing.

Observed in Wrangler's source, not documented [S45]:

- Wrangler uploads three buckets at a time, retries a bucket up to five times with waits of 1, 2, 4, 8 and 16 seconds, drops to one at a time after a gateway error, and pauses the whole upload when an answer carries `Retry-After`.
- When the hour runs out Wrangler stops with "Assets already uploaded have been saved, so the next attempt will automatically resume from this point". Uploaded files therefore survive an unfinished session.
- An upload that has website files and no code sends metadata with `assets` and no module at all. The API reference says an upload must include a module [S9]. **The two disagree**; the trial settles it (step 5).
- Wrangler now hashes with BLAKE3; the guide's example hashes with SHA-256 [S1]. Both take the file's base64 text followed by its extension and keep 32 characters. Two clients using different functions against one service implies the hash is a name chosen by the client and is not recomputed by Cloudflare. That is an inference; trial step 5 checks it.
- For some accounts the session token switches Wrangler to a newer path that sends one file per request as raw bytes (`POST …/assets/upload/{hash}`, up to 50 at once). It is not in the guide. Studio uses the documented bucket path only.
- The guide states no bucket size. Wrangler's comments speak of about 50 MiB a bucket.

The guide has small faults that an implementer should know of: its sample hashes are 26 characters long although the text says 32, and its code example passes the files in a different shape from the multipart form the text describes [S1].

Rate limits: 1,200 API calls in five minutes for one user, counted across tokens, and exceeding it blocks all calls for five minutes; the answer carries `retry-after` [S17]. Bucket uploads are few (a 3 GB tour is in the order of a hundred calls), so the limit is far away on this path. It would not be on any path that makes one call per file.

Wrangler as a bundled tool:

- Licence: "MIT OR Apache-2.0" [S45]. Shipping it is allowed with its notices.
- It needs Node 22.12 or newer and brings esbuild and the local Workers runtime with it, which are platform binaries of considerable size [S45].
- Its programmatic exports are all named `unstable_…` or `experimental_…` and are for local development; there is no supported function for "deploy this folder" [S45]. Driving it means running its command line as a child process under Electron's Node and reading text meant for people.
- It keeps its own sign-in in the user's profile, separate from anything Studio stores.

Wrangler is the supported path for people at a terminal. For a program, the HTTP API is the documented one, and it is three calls. The fallback, if the trial finds the API unusable in a way the documentation does not reveal, is Wrangler as a child process (trial step 7 times it so the choice is informed).

### 2.3 R2 uploads from Node

- **Which interface.** The S3-compatible API at `https://<account>.r2.cloudflarestorage.com`, region `auto` [S22]. The REST API has object calls too [S28], but it falls under the 1,200-per-five-minutes limit [S17] and Wrangler caps it at 300 MiB a file [S45] [S27]. Wrangler's `r2 object put` is that REST call.
- **Which SDK.** None is needed. The requests are signed with AWS Signature Version 4, which is about eighty lines over `node:crypto`; Cloudflare documents `aws4fetch`, a single small file under the MIT licence, for the same purpose [S30]. The AWS SDK works [S30] but adds a large dependency tree to an application that today has none of that kind. Recommendation: a small signer of Studio's own, tested against published signature vectors.
- **Large files.** Multipart: parts of 5 MiB to 5 GiB, all the same size except the last, at most 10,000 parts, objects up to 5 TiB; a single `PUT` goes up to 5 GiB [S21] [S27]. An unfinished multipart upload is removed after seven days unless a lifecycle rule says otherwise [S26]. Re-sending a part number replaces the part [S22].
- **Checksums.** `Content-MD5` on `PutObject` and `UploadPart`; CRC32, CRC32C, SHA-1 and SHA-256 per part; CRC64NVME for the whole object [S22]. A part's ETag is its MD5 [S27].
- **Conditional writes.** `If-None-Match: *` on `PutObject` makes "create only if absent" atomic; a second writer gets 412 [S22].
- **Only what changed.** With keys that contain the content's hash, a `HeadObject` (a read, 10 million a month free [S18]) answers "is it there" without listing. Listing is a write-class operation [S18], so Studio does not list to find changes.
- **Deleting.** `DeleteObject` and `DeleteObjects` exist and are free [S18] [S22]. Lifecycle rules can delete by prefix after a number of days [S26]; they cannot express "not referenced by a kept version", so Studio deletes by key itself.
- **Cache-Control and Content-Type** are stored with each object at upload [S22].
- **Public access**, three ways:

| Way | Needs | Notes |
| --- | --- | --- |
| The tour's own Worker reads the bucket and answers under the tour's address | Nothing beyond the Worker | Same origin, so no CORS. Each request counts as a Worker request [S19]. Range requests answered by the Worker from R2 [S29] |
| A custom domain on the bucket | The domain as a zone in the same account [S20]. A domain not on Cloudflare needs a partial setup, which is **Business and Enterprise plans only** [S42] | Cached at the edge for some file types only: `.webp` and `.bin` yes, `.json` and `.sog` no, unless a cache rule is added; nothing over 512 MB is cached [S20] [S38]. Cross-origin, so the bucket needs a CORS policy [S24] |
| The `r2.dev` address | Enabling it | Rate limited, no caching, documented as for development only [S20] [S21] |

- **CORS for the cross-origin way**: a policy allowing `GET` and `HEAD` from the tour's origin; after changing it the cache for the hostname has to be purged, because cached answers keep their old headers [S24]. The viewer reads `Content-Length` and `Content-Encoding` only to show progress, and tolerates both being absent (`src/rendering/radix/sog/sog.ts`, `fetchBytes`; `bytes.ts`).
- **The viewer does not make range requests.** A `.sog` archive, each SOGS texture and each collision file is fetched whole with a plain `fetch` (`openSogInput`, `urlSource`; `HOSTING.md` says the same). Range support matters only for audio and video elements (2.8).

### 2.4 Authentication for a desktop application

**Recommendation: an API token the user creates from a pre-filled Cloudflare page and pastes into Studio once.**

- **Template links.** A dashboard address can carry the permissions and a name, so the form opens already filled in; the person still presses the buttons. The page describes this as a way to share token requirements with users [S15]. Keys exist for exactly what Studio needs: `workers_scripts`, `workers_r2`, `account_settings`.
- **Permissions Studio asks for**, all at account level: **Workers Scripts: Edit** (create and deploy the tour; attach an own address, per the endpoint's own list [S32]), **Workers R2 Storage: Edit** (buckets and objects), **Account Settings: Read** (find the account). The permissions page shows the same permissions as "Edit" in one table and "Write" in another [S13]; the dashboard's wording is checked in the trial. No zone permission and no user permission is asked for. Cloudflare's own "Edit Cloudflare Workers" template asks for more: Workers KV, Workers Tail, Workers Routes on zones, user details and memberships [S14].
- **Creating it by hand** (if the link fails): My Profile → API Tokens → Create Token → start from scratch → add the three permissions → Continue to summary → Create Token; the secret is shown once [S16]. New tokens start with `cfut_` so that scanners can recognise them [S16].
- **Checking a token**: `GET /user/tokens/verify` [S16]. **Finding the account**: listing the accounts the token can see; the account details call names Account Settings Read among the permissions it accepts [S44].
- **S3 credentials for R2** come from the same token: the access key ID is the token's ID and the secret is the SHA-256 of the token's value [S23]. The page describes this for tokens with R2 permissions; that a token made from the template link behaves the same is an inference, checked in trial step 9.
- **OAuth.** Since 3 June 2026 anyone can register an OAuth client: private clients work for members of the registering account, public ones for everyone after the client's web domain is verified with a DNS record and a name, logo and address are supplied; desktop clients use the authorization-code flow with PKCE and no secret; scopes carry the names of token permissions [S12]. This would give the "your browser opens, Studio never sees a password" sign-in that the present wording (K1) promises. Three things stand in the way today: the pages read do not say whether a redirect to a local port is allowed; an OAuth sign-in yields no token ID and secret from which to derive S3 credentials, so large files would have no documented upload path; and a public client needs a web domain and upkeep by whoever distributes Studio. OAuth is the better experience later; the token is what can be built and relied on now. Decision 3.
- **Where the secret is kept.** Electron `safeStorage`, in a file under the Studio profile of this Windows user. Never in the project, the publishing record, the published site, a log or an error message. Section 8.
- **What only the owner can do in the dashboard** is in section 5.1.

### 2.5 Addresses, ranked for someone whose domain stays where it is

What each way needs was checked against the documentation, because it decides which shapes are open:

| Product | Subdomain of a domain whose DNS is elsewhere | Source |
| --- | --- | --- |
| Pages custom domain | **Yes**: add the domain to the Pages project, then one CNAME record at the present provider pointing to `<project>.pages.dev`. Adding only the record gives an error page. The apex needs Cloudflare's nameservers | [S46] |
| Workers custom domain | **No**: the hostname must belong to a zone on Cloudflare | [S3] [S31] |
| R2 custom domain | **No**: the domain must be a zone in the same account; the partial setup that would allow it is for Business and Enterprise plans | [S20] [S42] |

The options, best first for the owner's situation:

| # | Address | What the visitor sees | The user does | Studio does through the API | Storage shapes it allows | Cost |
| --- | --- | --- | --- | --- | --- | --- |
| 1 | **The address Cloudflare provides** | `https://harbour-tour.harbour-museum.workers.dev/`: the tour's name, then a name chosen once for the account | Chooses the two names | Everything: creates the account's name if there is none, creates the tour, switches the address on | Website files. Large files through the tour's own Worker (2.3) | Free |
| 2 | **A second domain kept at Cloudflare for tours** | `https://harbour.example-tours.com/` | Registers a domain in Cloudflare's dashboard (Register domains → search → Purchase → contact details → payment → Complete purchase; needs a verified e-mail address and a payment method; such a domain always uses Cloudflare's nameservers) [S47], or points a spare domain's nameservers at Cloudflare. Once | Attaches `<tour>.<domain>` to each tour; Cloudflare creates the DNS record and certificate [S31] [S32]. No DNS work per tour | Everything, including a bucket on its own address with edge caching (4.3) | The domain's yearly price, set by the ending and shown at purchase (the pricing page was not read) |
| 3 | **A subdomain of the present domain, one CNAME record** | `https://tour.example.com/` | Adds one CNAME record at the present DNS provider, for each tour | Would create the Pages project and add the domain to it (`POST …/pages/projects/{project}/domains` [S7]) | Website files. Large files only through a Pages Function reading the bucket; a bucket address of its own is not possible | Free. **Needs Pages, which this design does not build** (2.1) |
| 4 | **A link or redirect from the present site** | The present address, then the Cloudflare one | Whatever their site allows | Nothing; outside Studio | — | — |

Details of option 1, the Cloudflare-provided address:

- The tour's part is the Worker's name: letters, digits and hyphens, at most 63 characters, not starting or ending with a hyphen [S33]. Studio uses lower case only. It is unique within the account, not across Cloudflare, and is fixed when the tour is created: a different name is a new tour at a new link.
- The account's part is chosen once per account, is part of every tour's link and so is public, and can be changed in the dashboard (Workers & Pages → "Your subdomain" → Change), which changes every link at once [S33].
- Cloudflare describes `workers.dev` as meant for personal and non-critical sites and recommends an own domain for production; its Browser Integrity Check cannot be switched off there, which turns away some scripted clients before they reach the tour [S33]. For a person with a browser it is an ordinary HTTPS address.
- A Pages project's address would be `<project>.pages.dev`, one name, no account part [S46].

**Can scene files in storage be served in production without a zone at all?** Only through code that reads the bucket: the tour's Worker on its `workers.dev` address, or a Pages Function on `pages.dev`. The bucket's own `r2.dev` address is documented as not for production [S20]. Through a Worker every file is a Worker request: 100,000 a day on the free plan, then errors until midnight UTC; on the paid plan 10 million a month included, $0.30 a million after [S2] [S19]. The pages read do not say that a Worker on `workers.dev` can use the edge cache (they say so for custom domains and for Pages on `pages.dev`) [S41], so each request may travel to the bucket's region. This is why the design keeps scene files as website files and uses storage only for the few files that cannot be.

**What the browser needs.** In the recommended design everything is on one origin, so there is no CORS, no preflight and no exposed-header question. The viewer already supports another origin for scene files through `config/hosting.json` (`sceneUrl`, `colliderUrl`, `sceneUrls`, `collisionBaseUrl` in `shared/project.mjs`; an absolute `objectSog` per page), which is what a bucket on its own address would use.

**Preview addresses.** Workers can also serve each version at its own address [S33]. Studio switches this off (section 8).

### 2.6 Versions and rollback

- **Native.** Every upload is a version. The 100 most recent are always kept; others for 30 days. Rolling back is a new deployment that sends all traffic to an older version, and is possible to any of the newest 100 [S2] [S36]. The call is `POST /accounts/{account}/workers/scripts/{name}/deployments` with the version's ID at 100 per cent [S8]. The rollbacks page names the dashboard and Wrangler, not the API [S36].
- **Each version has its own list of files.** A file uploaded for one version is not served by another unless it is in that version's list too [S37]. A visitor who loaded the page before a deployment may then ask for a file the new version does not have. Cloudflare's advice is names that change with content, and keeping the files older pages still ask for [S37].
- **A rollback is refused** if the old version is bound to a bucket that no longer exists [S36]. Studio never deletes a bucket while the tour is published.
- **Storage files** are not versioned by R2 (no bucket versioning [S22]). Studio makes them consistent with any version by never reusing a name: the key contains the content's hash, each version's configuration names the keys it needs, and an object is deleted only when none of the versions Studio still offers refers to it (3.6).

### 2.7 Costs

Section 10.

### 2.8 What the documentation could not settle

Each is a step of `trial.md`:

| Question | Why it matters | Step |
| --- | --- | --- |
| Does a 1 to 3 GB tour upload and serve as website files, and how long does the first upload take? | Decides the shape | 6 |
| Is an upload with no code module accepted? | Decides whether every tour needs a one-line Worker | 5 |
| Is the hash recomputed by Cloudflare? Are names with spaces or `#` accepted? | Protocol details | 5 |
| Are website files served with HTTP/3 and compression on `workers.dev`? | #25, #26. The pages describe both as zone features and say nothing of `workers.dev` [S39] [S40] | 8 |
| Does audio play in Safari? | Website files answer a range request with the whole file and status 200, which Cloudflare says can break media playback in Safari [S35]. Tour audio uses an audio element (`src/tour-audio.ts`) | 8 |
| Do S3 credentials derive from the pasted token? | Decides how large files are uploaded | 9 |
| Does switching on R2 need a payment card? What error does the API give while it is off? | Setup wording | 9 |
| Does the token's Workers permission suffice to create the account's `workers.dev` name and to attach an own address? | Setup wording and token contents | 4, 12 |
| Is first view faster than the present host, also on a slow connection? | The point of the exercise | 10 |
| Can Studio label versions (annotations) and read them back? | Version list on a second computer | 11 |

### 2.9 "Would storage (R2) be faster?" What a visitor's download goes through

| Route | Where the file comes from | Edge cache | Limits on that cache | Protocol and compression | Needs |
| --- | --- | --- | --- | --- | --- |
| **Website file** on the Cloudflare address or an own address | Cloudflare's edge. Answers carry a cache status of hit or miss [S34]; where a miss is filled from is not documented | Yes, Cloudflare's own, no setting | 25 MiB a file is the product's limit | Compression by content type [S39]. HTTP/3 is a switch of a zone, on every plan [S40]; for the Cloudflare address nothing is stated | Nothing. Free plan |
| **Storage through the tour's Worker**, Cloudflare address | The bucket, which lives in one region, on every request | None documented on `workers.dev` [S41] | — | As above | Nothing, but each request is a Worker request |
| **Storage through the tour's Worker**, own address | The bucket, unless the Worker stores answers in the edge cache, which works on custom domains; that cache is per location, not shared between locations, and holds nothing over 512 MB [S41] [S2] | Possible, per location | 512 MB | As above; HTTP/3 by the zone's switch | A domain on Cloudflare |
| **Bucket on its own address** | The edge cache when the file is in it; otherwise the bucket's region | Yes, for some endings by default: `.webp`, `.bin`, `.mp3` are cached; `.json`, `.sog` and HTML are not, until a cache rule says so [S20] [S38] | 512 MB on Free, Pro and Business; 5 GB on Enterprise [S38] | Zone features apply | A domain on Cloudflare; a cache rule; a CORS policy |

What sits between locations: **Smart Tiered Cache** lets edge locations ask one upper location near the origin before the origin itself; it is included on every zone plan, is switched on per zone, and Cloudflare recommends it for buckets [S48] [S20]. **Cache Reserve**, a paid store that keeps cached files longer, is passed over by requests to a public bucket's address [S49], so it buys nothing here. Both need a zone.

What this means:

- **Time to first view** is made of the viewer's code, the tour's data and the first scene's coarse files. All fit as website files. No route through storage has fewer steps than a website file, and without a zone every route through storage has more.
- **Time to full detail** is several hundred scene files. As website files they are edge-served. From a bucket they are equally fast once cached at the visitor's location and slower on the first request there, most of all for a visitor far from the bucket's region.
- **A 1.5 GB archive** is over 512 MB, so no plan below Enterprise caches it anywhere: it always comes from the bucket's region. Storage is the only place it can be, not a faster place.
- **Paying** changes none of this. The $5 plan raises limits; a paid zone plan changes the default compression method [S39] and nothing this design depends on.

The documentation gives no timings and does not say how quickly a website file's first request is answered at a location that has not served it before. Trial steps 8 and 10 measure a cold and a warm fetch of the same scene by both routes.

### 2.10 Many tours, and an account that hosts other things

| Question | Recommendation | Why |
| --- | --- | --- |
| One Worker per tour, or several tours under one? | **One per tour** | Each tour has its own versions and put-back, its own file allowance (20,000 or 100,000 a version [S2]) and can be deleted alone. Several tours under one address would share one allowance, every publish would be a version of all of them, and a computer publishing one tour would have to hold the file list of the others |
| One bucket, or one per tour? | **One per tour, made only when the tour needs it** | Deleting a tour is deleting its bucket; a mistake cannot reach another tour's files. The cost is losing the sharing of an identical archive between two tours |
| Names | Worker: the name in the address. Bucket: `<name>-files` | The user recognises both in Cloudflare's dashboard |

Limits that bite:

| Limit | Value | Shared with |
| --- | --- | --- |
| Workers per account | 100 free, 500 paid [S2] | Everything else the user runs on Workers |
| Files per tour version | 20,000 free, 100,000 paid [S2] | — |
| Own addresses per zone | 100 [S2] | Other Workers on that zone |
| Large-file fetches on the free plan | 100,000 Worker requests a day [S2] | All tours and all other Workers of the account |
| Storage allowance | 10 GB, 1 million writes, 10 million reads a month [S18] | All tours and anything else the account keeps in R2 |
| Buckets | 100,000 by default [S21]; 100 own addresses a bucket [S21] | — |
| API calls | 1,200 in five minutes for the user [S17] | The dashboard and every other tool |
| Deploys | No limit on deploys was found in the pages read | |

**How Studio knows what is its own.** Three marks, and the rule that all that apply must agree before Studio lists a thing as a tour or changes it:

1. On the Worker: the tags `3dgs-studio` and `site-<siteId>`, written with every upload.
2. In the published site: `config/site-publication.json` with the format name `spark-tour-site` and the same `siteId` (the existing mark of a Studio website).
3. In the bucket: `studio/marker.json` with the same `siteId` and the Worker's name.

A Worker without the tags is never listed, never offered, never changed. A bucket is touched only when its name is the one recorded for the tour and its marker agrees. Nothing is recognised by name alone.

**A second computer, or Studio installed again.** Connecting the account is enough: Studio lists the Workers that carry its tag (**Your tours on Cloudflare**, 5.5). A project that has a publishing record finds its tour by `siteId`. A project without one is offered the list to connect to, with a pasted link as the other way in.

### 2.11 Free and paid, each as a first choice

| What | Cloudflare's name, price | What it buys | Studio does | The one thing the user does in Cloudflare |
| --- | --- | --- | --- | --- |
| **Free** | Workers Free; R2's free allowance | Tours of up to 20,000 files each, 100 tours, unlimited visits to website files; 10 GB of storage for files over 25 MB; 100,000 large-file fetches a day | Everything | Nothing; or, for a tour with a file over 25 MB, switch storage on once (R2 → Overview → checkout [S25]) |
| **More room** | Workers Paid, $5 a month for the account [S19] | Tours of up to 100,000 files; 500 tours; no daily limit on large-file fetches (10 million a month included) | Detects the need before sending; retries after the user returns | Workers & Pages → plans → choose the paid plan; a payment method |
| **More storage** | R2 beyond its allowance, $0.015 a GB-month [S18] | Large files beyond 10 GB in total | Shows what each tour stores; removes what no kept version uses | Nothing more once storage is on; billing follows use |
| **An own name, and the zone's features** | A domain at Cloudflare, yearly | The tour's address on a domain of the user's; the zone's HTTP/3 switch; Smart Tiered Cache; edge caching of large files up to 512 MB from a bucket address (4.3) | Attaches an address to each tour | Register domains → Purchase [S47] |
| Not needed | A paid zone plan (Pro, Business) | A different default compression method [S39]; usage e-mails [S50]. Nothing this design uses | — | — |
| No use here | Cache Reserve | Passed over for bucket addresses [S49] | — | — |

Useful to someone who wants to stay free, and all in Cloudflare's dashboard, not in Studio: budget alerts by e-mail, and a spending limit for Workers that blocks further requests when reached [S50].

### 2.12 What the API can report about use and cost

| Studio wants to show | Available with the three permissions? |
| --- | --- |
| Which tours exist, their addresses, versions, last publish | Yes: Workers, their tags, versions, deployments and attached addresses |
| Files and bytes at the web address | Not from the API; no call was found that totals a Worker's files. Studio reads them from the version file it wrote into each tour |
| Bytes in storage | Yes: from Studio's index in the bucket, and from listing the bucket |
| Requests and visits | No. Request figures are in the analytics interface, which needs a further read permission (Account Analytics); whether free website-file requests are counted there at all was not found |
| What the account is charged | No. Usage and billing calls exist but are marked alpha, one of them restricted [S51], and would need billing permission. Studio does not ask for it |
| Which plan the account is on | No, for the same reason. Studio learns "the paid plan is needed" from its own count and "the paid plan is missing" from Cloudflare refusing |
| Cancelling a subscription | Subscription calls exist in the reference [S51]; the billing pages describe cancelling only in the dashboard: Billing → Subscriptions → Cancel, effective at the end of the period, no refund [S52]. Studio does not cancel anything; it sends the user there |

So the estimate Studio shows is built from what it knows (bytes stored, file counts, which tours need the paid plan), states what it cannot know (visits; anything else on the account), and links to Cloudflare's own billable-usage page for the real figure [S50].

### 2.13 Other things an author may want

| Wish | Facts | Verdict |
| --- | --- | --- |
| **A password or e-mail gate on a tour** | Cloudflare Access can protect one Worker on all its addresses, switched on from the Worker's Access tab or by one API call; the account must have Zero Trust enabled; policies can admit named e-mail addresses or a whole e-mail domain [S53]. The free plan's seat allowance was not read | **Later.** A real wish with a short path. It needs a further token permission and a design for who is let in. The panel keeps a Details row free for "Who can open it" |
| **A domain bought through Cloudflare** | 2.5, option 2. A registrar API exists in beta since April 2026 (seen in search results, not read) | **First build**, as an address the user brings: Studio attaches, the user buys. Buying from inside Studio: out, a purchase belongs in Cloudflare's own checkout |
| **Analytics: visits per tour** | Web Analytics counts page loads and load times; it needs a script tag in the page, placed by hand for a site that is not behind a zone, and automatically for zones and Pages projects [S54]. Nothing was found for Workers' website files | **Later.** It means adding a script to the published viewer and a privacy statement for visitors, which is the owner's decision, not a default |
| **Image or bandwidth features for large files** | Cloudflare's image products resize pictures; scene textures must arrive byte for byte. Bandwidth is not charged [S18] | **Out.** Nothing here helps a tour |
| **Region of the bucket** | A location can be suggested when the bucket is made, and jurisdictions (EU, FedRAMP) restrict where data lives [S23] [S28] | **Later**, and only as an automatic hint taken from where the author is. A jurisdiction choice is out until someone needs it |
| **Protection against hotlinking or scraping** | The zone features for this need a zone; on the Cloudflare address there is only the fixed Browser Integrity Check [S33]. A tour's files are public to anyone who has the link, by the nature of a public tour | **Out.** A gate (Access) is the honest answer for a tour that must not be copied |
| **Taking a tour offline on a date** | Nothing native was found; Studio is not running on that date | **Out** of the first build. **Take down** in the manage view is the manual form |
| **Moving a tour here from GitHub or an own server** | Nothing to move: publishing to Cloudflare from the project makes the tour there. The other place keeps what it has until the author stops or removes it. Section 5.12 of the main design already lets a project use several destinations | **First build**, with no extra code. One sentence in the guide when another destination is in use |

### 2.14 How to present the choices: the pattern chosen

Sources: progressive disclosure shows the few options most people need first and the rest only on request, which helps newcomers avoid mistakes, provided the split is right and the way to the rest is obvious; a sequence of steps suits choices that are distinct and loosely connected, and suits badly choices people must go back and forth between [S55]. One question to a page, asked only if the answer is needed, with what is already known carried forward and not asked again [S56]. Say what to expect before it happens, and prevent a costly mistake before it is made [S57].

The pattern chosen is **recommend one, with its reason and its price; alternatives one click away**:

1. Studio answers what it can itself (how big the tour is, whether any file is too large) and shows those as facts, not questions.
2. It asks only what it cannot know, one question at a time, each with the consequence written beside each answer. There are at most two such questions (5.2).
3. It ends on one card: the setup, why, what it costs a month, and what the user still has to do in Cloudflare, if anything.
4. **Compare the other ways** opens a small table of the alternatives, each with cost and consequence, and choosing one replaces the card.

Rejected: a plan table up front (it asks a newcomer to compare things they have no way to weigh); a settings form (the wall of switches the owner rules out); a long wizard (the choices are few, and two of them are settled by measuring the tour).

---

## 3. The recommended architecture

### 3.1 In one picture

```
 Studio (Electron main process)                                   Cloudflare account of the owner
 ───────────────────────────────                                  ────────────────────────────────────────────────
 project files ──▶ site listing (no copy)                         Worker "harbour-tour"   ← one per tour
                    │  path, source file, size, hash                ├─ website files (static assets), ≤ 25 MiB each
                    │  hash cache: only changed files are read      │    viewer, config/, pages, images, audio,
                    ▼                                               │    streamed scene folders, collision pairs
              split by one rule                                     ├─ versions: every publish, newest 100 kept
               │              │                                     ├─ address: harbour-tour.<account>.workers.dev
     ≤ 25 MiB  │              │  > 25 MiB (only if any)             │            and an own address, if attached
               ▼              ▼                                     └─ only when the tour has files > 25 MiB:
   1 upload session     S3 multipart, signed          ───────▶         a 30-line script + binding to the bucket,
     (full manifest)    with the token's S3 keys                       answering /_big/<hash>/<name> from it
   2 missing buckets          │
   3 deploy version ──────────┼───────────────────────────▶       R2 bucket "harbour-tour-files"  ← only if needed
               │              ▼                                     ├─ big/<hash>/<name>     never overwritten
               ▼        HEAD first: skip if present                 └─ studio/index.json     which version uses what
   verify from the live address:
   version file, one scene file, a missing file, a big file
```

One Worker per tour holds everything a visitor fetches, under one address. Storage exists only for files that cannot be website files, and visitors reach those through the same Worker, so the browser sees one origin.

### 3.2 What goes where

| Goes to the web address as a website file | Goes to storage |
| --- | --- |
| Every file of 25 MiB or less: the viewer, `index.html`, `config/`, generated pages, images, panoramas, audio, `licenses/`, each streamed SOGS folder whole (`lod-meta.json`, chunk manifests, WebP textures, SH palettes), each voxel collision pair, small `.sog` archives | Every file over 25 MiB: single `.sog` scene archives, large object-inspector archives, and any other file that large |

Never uploaded: `Launch Tour.exe`, `.spark-tour-publish.json`, anything the existing upload audit refuses.

The published `config/hosting.json` and `config/tour.json` differ from the project's only where a file went to storage: a scene's entry in `sceneUrls`, or a page's `objectSog`, becomes `./_big/<hash>/<name>`. The project's own files are not changed. This uses fields the viewer already reads; the viewer needs no change.

### 3.3 Publishing, call by call

| Step in the panel | What happens | Calls |
| --- | --- | --- |
| Checking the tour | Preflight: token still valid; missing files; count against the plan's limit; whether storage is needed and switched on; the name | `GET /user/tokens/verify`; `GET /accounts/{a}/workers/scripts/{name}` settings; if storage is needed `GET /accounts/{a}/r2/buckets/{bucket}` |
| Building the website | The site listing: every published path with its source file on disk; generated files (configuration, pages, version file, `_headers` text) written to a small staging folder. Scene files are not copied. Hashes computed for files whose size or time changed since the cache | none |
| Sending large files to Cloudflare's storage (only if any) | For each: `HeadObject`; if absent, multipart upload in 32 MiB parts, four at a time, `Content-MD5` per part, completed with `If-None-Match: *` | S3: `HeadObject`, `CreateMultipartUpload`, `UploadPart`, `CompleteMultipartUpload`; resume with `ListParts` |
| Sending to Cloudflare | Upload session with the full manifest; upload the buckets that come back, three at a time | `POST …/assets-upload-session`; `POST …/workers/assets/upload?base64=true` |
| Putting it online | One call makes the version and deploys it: completion token, asset settings with the `_headers` text, tags `3dgs-studio` and `site-<siteId>`, a message with the revision; with storage, also the script and the bucket binding. First publish only: switch the `workers.dev` address on and preview addresses off | `PUT /accounts/{a}/workers/scripts/{name}`; first time `POST …/scripts/{name}/subdomain` |
| Checking the live tour | 3.5 | `GET` on the tour's address only |

Until "Putting it online" nothing a visitor sees has changed. Stopping or losing the connection before it leaves the live tour as it was; what was already uploaded is kept by Cloudflare and is not sent again.

### 3.4 Only what changed

Three layers, none of which reads a file that did not change:

1. **Hash cache on this computer.** For each published path: size, modification time, hash. A file is read again only when size or time differ. This is the rule of plan.md's "Publishing speed" section applied to hashing.
2. **Cloudflare's answer to the manifest.** Only hashes it lacks come back.
3. **Storage.** The key contains the hash; a `HeadObject` says whether it is there.

A publish after changing one bubble's text: the listing is rebuilt from the cache, the manifest is sent, two hashes come back (`config/tour.json`, `config/site-publication.json`), one small bucket is uploaded, the version is deployed. The target is under fifteen seconds on an ordinary connection; the release gate measures it.

The hash follows the documented example exactly: SHA-256 over the file's base64 text followed by its extension, first 32 hexadecimal characters [S1]. It is computed as a stream, in a worker thread.

### 3.5 Verify

From the tour's real address, with no credentials, after "Putting it online":

| Check | Passes when |
| --- | --- |
| `config/site-publication.json` | It carries this tour's publishing ID and the revision just sent. Until it does, the state is "Online. Cloudflare is still switching to the new version" and Studio keeps checking (a deployment takes time to reach every location [S36]) |
| One scene file (the first scene's entry file) and one texture | Status 200, the right content type, the cache header of 9.2 |
| One collision file | Status 200 |
| A path that does not exist | Status 404, not the viewer's page |
| A `.mjs` file | A JavaScript content type |
| One large file, if any | `HEAD` gives 200 and the right length; `Range: bytes=0-0` gives 206 |

`readSiteVersion` (plan task C) is allowed to contact the recorded `workers.dev` address and the own addresses that Cloudflare's API lists for this Worker, and no other host.

### 3.6 Versions and put back

- **List.** Cloudflare's versions of the Worker, newest first, that carry Studio's tag; date and source ("Project version '…'") from the message Studio attached. Studio shows the newest ten.
- **Put back.** One call deploys the chosen version at 100 per cent. Nothing is uploaded. The state becomes "An earlier version is online", with **Publish my project** to go forward. The list does not change: on Cloudflare a put-back selects a version, it does not add one.
- **Updated from somewhere else.** If the version that is live is not the one this computer last deployed or put back, the state is "The tour online was updated from somewhere else", with the two existing choices.
- **Storage.** `studio/index.json` in the bucket records, for each of the newest ten versions, the keys it uses. After a successful publish Studio deletes objects under `big/` that none of those ten uses and that have been unused for at least seven days. A visitor in the middle of a visit keeps working: the files of the version they loaded stay for at least seven days after it stops being live. Studio offers no version older than the ten whose files it guarantees.
- **Mid-visit visitors and website files.** A version's file list also carries the scene files of the version before it that the new version no longer uses, so a visitor who loaded the previous version can finish (Cloudflare's own advice [S37]). These cost no upload, since Cloudflare has them, but count towards the file limit; they are dropped first if the limit is near.

### 3.7 A second computer

The project's publishing record names the account, the Worker and the address. On another computer the panel says "Online, but not connected on this computer"; connecting the same Cloudflare account is all there is to do. Nothing is downloaded, because there is no website folder. With no record at all (a project restored from backup), the author pastes the tour's link; Studio reads the version file there, finds the Worker with that publishing ID in the account, and connects.

### 3.8 How it fits the destination contract (5.13 of the main design)

| Contract call | Cloudflare |
| --- | --- |
| `describe()` | Needs a Cloudflare account. No Git. Limits: 20,000 files (free plan), 100,000 (paid). Link row: the tour's link |
| `setup` fields | One: **Name in the web address** → free / holds this tour / holds something else / not allowed. On an account that has never had a Cloudflare address, a second, once: **Name for your Cloudflare addresses** |
| `status(record)` | Token present and valid; the live version; whether it is the one last sent from here |
| `preflight` | Missing files; count against the limit; storage needed and on; token permissions. All problems at once |
| `upload` | Storage files, then website files. Resumable; stops on the signal |
| `verify` | 3.5: done / pending / failed |
| `versions`, `rollback` | Always; native |
| `attach(address)` | From the tour's link |
| `forget(record)` | Forgets the link; changes nothing on Cloudflare |
| `remove(record)` (new, optional in the contract) | Takes the tour offline: deletes the Worker and the bucket (decision 5) |

Not used by this destination: the shared "website folder kept as a Git repository" part, the folder lookup of 5.11, Move, Find and Download again.

---

## 4. What Studio decides, and what the owner decides

### 4.1 Decided by Studio, never asked

| Question | Rule |
| --- | --- |
| Website file or storage? | A file of 25 MiB or less is a website file. A larger one goes to storage. Nothing else goes to storage |
| Is storage created? | Only when the tour has such a file |
| Bucket name, location | `<name>-files`, location left to Cloudflare |
| Worker script | None, unless storage is used (or trial step 5 shows one is required) |
| Address | The `workers.dev` link; an own address replaces it in the panel as soon as Cloudflare lists one for the Worker |
| Headers, caching, compression | Section 9. No settings |
| How many versions | Cloudflare keeps 100; Studio lists ten and keeps their storage files |
| Which account | The only one the token can see; a list appears only when there are several |
| Too many files | Studio stops before sending and says what the limit is (5.4). It does not quietly move scenes into storage |

### 4.2 Asked of the author

| Choice | Why it cannot be worked out |
| --- | --- |
| The token | Only the owner can grant access |
| **Name in the web address** (filled in from the tour's title) | It is public and lasting |
| **Name for your Cloudflare addresses**, once per account, only if the account has none (filled in from the account's name) | The same |
| **Use your own address…**, optional, under Details | Only the owner knows which address |

Four at most, two of them once per account, one optional. There is no setting for storage, caching, regions, plans or versions.

### 4.3 If the trial goes the other way: scene files in storage

If website files turn out not to carry gigabytes (upload too slow or refused, or serving poor), the rule of 4.1 changes to "scene folders, collision pairs and archives go to storage; the rest are website files", and nothing else in the panel changes. Two ways to serve them were costed (section 10):

- **Through the tour's Worker**: works with any address, same origin. Every scene file request is a Worker request: the free plan's 100,000 a day is reached at a few hundred visits a day, and the paid plan charges per request beyond 10 million a month.
- **From a custom domain on the bucket**: requests are not charged, only reads from storage on a cache miss. Needs the owner's domain as a zone on Cloudflare, a CORS policy, and a cache rule on the zone so that `.json` and `.sog` are cached, which means a zone permission in the token.

The plan (CF6) keeps the storage code independent of which files are sent to it, so this is a change of one rule and, for the second way, one more task.

---

## 5. The panel, screen by screen

The panel, tiles, progress list, Earlier versions and Details are those of the main design. `mockup.html` shows every state below; names in brackets are its states. Wording IDs refer to section 6.

### 5.1 Once, in Cloudflare's dashboard

What Studio cannot do for the owner, with the clicks as the documentation gives them:

| When | What | Clicks |
| --- | --- | --- |
| Always | An account | Sign up at Cloudflare; confirm the e-mail address |
| Always | The token | From Studio's link: the form is filled in → **Continue to summary** → **Create Token** → copy. By hand: My Profile → API Tokens → Create Token → start from scratch → Account: Workers Scripts Edit, Workers R2 Storage Edit, Account Settings Read → Continue to summary → Create Token [S16] |
| Tours with a file over 25 MB | Switch on storage | Storage & databases → R2 → Overview → complete the checkout [S25]. Whether a card is asked for is not stated |
| Tours with more than 20,000 files | The paid Workers plan, $5 a month | Workers & Pages → plans (the exact label is checked in the trial) |
| An own address | The domain as a zone in the account | Add the domain to Cloudflare and change its nameservers at the registrar. Then Studio attaches the address, or by hand: Workers & Pages → the tour → Settings → Domains & Routes → Add → Custom Domain [S31] |

### 5.2 First time

1. **Tiles** [`tiles`]. The Cloudflare tile has no "Coming later" tag (C5 changes; 6.1).
2. **Connect** [`connect`]. K1, the button K7, the field K8 with **Connect** (K9), the note K10.
   - Token refused → K11 under the field [`connect-refused`].
   - Token lacks a permission → K12, naming what is missing [`connect-lacks`].
   - Several accounts → K13, one list.
   - No internet → the existing `no-answer`.
3. **Name** [`setup`]. Connected line K14. Field K2, checked as typed (K15: free / holds this tour → **Connect to that tour** / holds something else / not allowed) [`setup-taken`, `setup-other`]. Only on an account without a Cloudflare address: field K16 [`setup-first-address`]. One line saying what goes where: K3a when everything is a website file, K3b when some files go to storage [`setup-storage`]. The public notice K17. **Publish · About {size}** and the existing line G19.
4. **Publishing** [`progress`]. Steps K4; beside **Stop**, K18. If Cloudflare asks Studio to wait, the line K19 appears under the active step and the upload continues by itself.
5. **Finished** [`synced`]. K5: headline, sentence, the link with **Copy link**, **Open tour**.

Three actions for a returning author with a token: choose the tile, check the name, **Publish**.

### 5.3 Afterwards

| State | Shows | Main action |
| --- | --- | --- |
| Changes [`changes`] | "You have changes that are not online" · "The tour online is the version from {date}." | **Publish changes** |
| Still switching [`switching`] | K21 | **Check again** · Open tour. Clears itself |
| Earlier versions [`versions`], confirmation [`putback`], after [`earlier`] | The list (K20 under it); K22 as confirmation; "An earlier version is online" | **Put back** → **Put it back**; afterwards **Publish my project** |
| Updated elsewhere [`elsewhere`] | M32 to M38 of the main design, with "online" for "on GitHub" | **Publish my version…** |
| Not connected here [`newcomputer`] | K23 | **Connect to Cloudflare** |
| Token missing, revoked or expired [`signedout`] | K24 | **Connect to Cloudflare** |
| Own address [`own-address`, `own-waiting`] | K28 dialog; afterwards the own address is the link row and K25 shows until Cloudflare has set it up | **Use this address** |
| Details [`details`] | K6 | |
| Stop publishing [`forget`] | K30 | **Stop publishing** |
| Take offline [`offline`] | K29, with the name typed to confirm | **Take it offline** |

### 5.4 Failures

Every failure the research shows is likely. Codes without a K number are existing codes of the main design's 6.5, with "The tour online has not changed." as `{place unchanged}`.

| Cause | Detected | Code | Panel | Offers |
| --- | --- | --- | --- | --- |
| Storage not switched on | Preflight, when the tour has a file over 25 MiB and the bucket call is refused | `storage-off` | K31 [`fail-storage`] | **Switch on storage in Cloudflare ↗** · **Check again** · Publish somewhere else… |
| Token lacks a permission | Preflight, or a 403 during publish | `no-permission` | K32 [`fail-permission`] | **Connect again** · Publish somewhere else… |
| Token revoked or expired | 401 | sign-in needed | K24 | **Connect to Cloudflare** |
| Name taken | As typed | (setup line) | K15 | Connect to that tour · another name |
| Domain not on Cloudflare | In the own-address dialog | (dialog line) | K26 | Leave it empty · Add the domain in Cloudflare ↗ |
| Own address already in use | Cloudflare refuses the attach | (dialog line) | K27 | Another address |
| A file over 25 MB | Not a failure: it goes to storage | — | K3b | — |
| More files than the plan allows | Preflight (count over 20,000), or Cloudflare refusing the manifest | `too-many-files` | K33 [`fail-count`] | **See Cloudflare's plans ↗** · **Check again** · Publish somewhere else… |
| More than 100,000 files | Preflight | `too-many-files` | K34 | Publish somewhere else… |
| Upload interrupted | Network error after retries | `upload-interrupted` | Existing wording [`fail-upload`] | **Continue upload** · Not now |
| Stopped by the author | Stop | `upload-stopped` | Existing wording | **Continue upload** · Not now |
| Rate limited | 429 with `retry-after` | — while Studio waits (K19); `rate-limited` if the wait would exceed five minutes | K35 [`fail-rate`] | **Continue now** · Not now. Continues by itself at the time shown |
| Upload ran over an hour | Session token expired | — | Not shown: Studio opens a new session, which asks only for what is still missing | — |
| Files missing | Preflight | `files-missing` | Existing | **Check again** |
| A file looks private | The existing audit | `looks-private` | Existing | **Check again** |
| The tour was deleted in Cloudflare | 404 on the Worker | `place-gone` | K36 [`fail-gone`] | **Publish it again as new** · Publish somewhere else… |
| Cloudflare did not answer | Timeout | `no-answer` | Existing, "Cloudflare" for "GitHub" | **Try again** |
| Live tour does not show the version after two minutes | Verify | `not-showing` | K37 | **Check again** · Open tour |
| Anything else | | `unexpected` | Existing, with `service-says` carrying Cloudflare's message | **Try again** |

Not applicable to Cloudflare, and so absent from its column of the state table: folder missing or moved, folder changed by hand, a file in the way, a needed tool missing, not enough disk space for a website folder.

---

## 6. Wording

Rules as in the main design's section 6. In addition: "token" is used, because it is Cloudflare's word for what the owner copies; "Worker", "R2", "bucket", "static assets", "deploy" appear only under Technical details, except "R2" once in brackets where the owner has to find it in Cloudflare's menu. "Cloudflare's storage" is R2; "the web address" is the Worker's address.

### 6.1 Changed strings of the main design

| ID | Now | Becomes |
| --- | --- | --- |
| C5 | **Cloudflare** — For large tours. The big scene files go to Cloudflare's storage and the tour to a Cloudflare web address. Studio sets both up and keeps them in step. | **Cloudflare** — The tour gets a fast web address on Cloudflare's network, free for most tours. Studio sets it up, sends only what changed, and keeps every version. |
| C6 | Coming later | Removed when the destination is built |

### 6.2 Cloudflare (replaces K1 to K6 of the main design's 6.7)

| ID | Where | Text |
| --- | --- | --- |
| K1 | Before connecting | First, connect Studio to your Cloudflare account. Studio opens a Cloudflare page in your browser with the right permissions already chosen. Create the token there, copy it, and paste it here. |
| K2 | Field | Name in the web address — Your link will be {address} |
| K3a | What goes where, nothing over 25 MB | Everything in this tour goes to the web address. Cloudflare's free plan covers that. |
| K3b | What goes where, some files over 25 MB | {n} files in this tour are larger than 25 MB ({size} in all), too large for the web address itself. Studio puts them in Cloudflare's storage and serves them from the same link. Cloudflare may charge for storage beyond its free allowance. |
| K4 | Steps | Checking the tour · Building the website · Sending large files to Cloudflare's storage · {sent} of {total} · Sending to Cloudflare · {sent} of {total} · Putting it online · Checking the live tour |
| K5 | Finished | Online and up to date — Published {when}. Cloudflare is showing the same tour you have here. — {address} · Copy link · Open tour |
| K6 | Details rows | Published with: Cloudflare · {name} ↗ — Cloudflare account: {account} · Disconnect — Address: {address} · Use your own address… / {own address} · Remove… — Size: {size} at the web address, {count} of {limit} files / and {size} in Cloudflare's storage, for this version and the {n} before it — Scene files (D2) — Publish somewhere else… · Stop publishing to Cloudflare… · Take the tour offline… |
| K7 | Button | Open Cloudflare to create a token ↗ |
| K8 | Field | Paste the token here |
| K9 | Button | Connect |
| K10 | Note | No Cloudflare account yet? Create one free ↗, then come back. The token is kept on this computer only, locked to your Windows account. It is never saved in the project. |
| K11 | Token refused | Cloudflare did not accept that token. Check that you copied all of it, or create a new one. |
| K12 | Token lacks a permission | This token is not allowed to {publish websites / use storage / see your account}. Create a new one with the button above; the Cloudflare page has the right permissions chosen. |
| K13 | Several accounts | Which Cloudflare account? |
| K14 | Connected | Connected to Cloudflare account **{account}** · Use a different account |
| K15 | Name, as typed | {address} is free. Studio will create it. / {address} already holds this tour: "{title}", last published {date}. · Connect to that tour · or type a different name / That name is already used for something else in this Cloudflare account. Choose another name. / Use small letters, numbers and hyphens, 63 at most. |
| K16 | Field, once per account | Name for your Cloudflare addresses — Every tour from this account will be at https://tour-name.{this name}.workers.dev. It is public, and you choose it once. / {name}.workers.dev is free. / That name is taken. Choose another. |
| K17 | Public notice | Anyone with the link can open the tour and download its files. |
| K18 | Beside Stop | Stopping is safe. The tour online does not change until everything has been sent. |
| K19 | Under the active step | Cloudflare asked Studio to slow down. Continuing in {n} seconds. |
| K20 | Under the version list | Putting a version back does not change your project. Studio keeps the newest 10 versions. |
| K21 | Still switching | Online. Cloudflare is still switching to the new version — This normally takes less than a minute. Studio keeps checking. |
| K22 | Put back, confirmation | Put the version from {date} back? — The tour online will be the tour as it was on {date}. Nothing is uploaded. Your project is not changed, and today's version stays in this list. — Put it back · Cancel |
| K23 | Another computer | Online, but not connected on this computer — This tour was published from another computer. To publish from here, connect Studio to the same Cloudflare account. Nothing is downloaded. — Connect to Cloudflare · Publish somewhere else… |
| K24 | Token missing or no longer valid | Connect to Cloudflare to publish — Last published from here on {date}. Studio can't check Cloudflare until you connect. — Connect to Cloudflare |
| K25 | Own address pending | Online. Your own address is not ready yet — Cloudflare is setting up {hostname}, which can take a few minutes. The tour already works at {address}. — Check again |
| K26 | Own address, domain not on Cloudflare | {domain} is not in this Cloudflare account. An address of your own has to belong to a domain that Cloudflare manages. Add the domain in Cloudflare ↗, or leave this empty and keep the link you have. |
| K27 | Own address in use | {hostname} is already used for something else in Cloudflare. Choose a different address, or remove the other use in Cloudflare first. |
| K28 | Own address dialog | Use your own address — For example tour.example.com. The domain has to be managed by Cloudflare in this account. — Address — Use this address · Cancel |
| K29 | Take offline | Take the tour offline? — {address} will stop working. Cloudflare deletes the published tour, its earlier versions and its files in storage. Your project is not changed. This can't be undone; publishing again makes a new copy. — Type the tour's name to confirm — Take it offline · Cancel |
| K30 | Stop publishing | Stop publishing to Cloudflare from this project? — The tour stays online. Studio just forgets the link. You can connect again later. — Stop publishing · Cancel — To remove it from the internet, use Take the tour offline… |
| K31 | `storage-off` | Cloudflare's storage is not switched on for this account — {n} files in this tour are larger than 25 MB and have to go into Cloudflare's storage (R2). It has a free allowance, but Cloudflare asks you to switch it on once. Nothing was sent. — Switch on storage in Cloudflare ↗ · Check again — In Cloudflare: Storage & databases → R2 → Overview, then follow the steps there. |
| K32 | `no-permission` | This Cloudflare token can't change the tour — It is not allowed to {publish websites / use storage}. Create a new token; the Cloudflare page has the right permissions chosen. — Connect again · Publish somewhere else… |
| K33 | `too-many-files`, free plan | This tour has too many files for Cloudflare's free plan — It has {count} files. Cloudflare's free plan takes 20,000; its paid plan ($5 a month) takes 100,000. Nothing was sent. — See Cloudflare's plans ↗ · Check again · Publish somewhere else… |
| K34 | `too-many-files`, any plan | This tour has too many files for Cloudflare — It has {count} files; Cloudflare takes 100,000. Nothing was sent. — Publish somewhere else… |
| K35 | `rate-limited` | Cloudflare asked Studio to wait — Cloudflare limits how fast files can be sent. {sent} of {total} were sent. The tour online has not changed. Studio continues by itself at {time}. — Continue now · Not now |
| K36 | `place-gone` | Studio can't find the tour on Cloudflare any more — {name} was deleted in Cloudflare, or this token can no longer see it. — Publish it again as new · Publish somewhere else… |
| K37 | `not-showing` | Sent, but the live tour is not showing it — Cloudflare accepted the new version, but {address} still shows the one from {date}. — Check again · Open tour |
| K38 | Disconnect | Disconnect from Cloudflare on this computer? — Studio forgets the token. Published tours stay online. To stop the token working anywhere, also delete it in Cloudflare ↗. — Disconnect · Cancel |
| K39 | Connect existing | Connect to a tour that is already on Cloudflare — Use this when the tour was published before, from another computer or another copy of the project. — The tour's link · Find it |
| K40 | Technical details | Worker: {name} — Account ID — Version ID — Storage bucket — Open in Cloudflare ↗ |

---

## 7. What is stored where

| Where | What | Notes |
| --- | --- | --- |
| Project, private: `.spark-tour-publish.json`, `places.cloudflare` | `siteId`, `accountId`, `accountName` (as last seen), `name`, `address`, `ownAddress` (as last seen), `usesStorage`, `last` {`revision`, `versionId`, `publishedAt`, `fingerprint`, `status`, `bytes`, `files`} | Travels with the project; never exported, served or uploaded, as today. No secret. An account ID is an identifier, not a credential |
| This computer: `<userData>/cloudflare-credentials.bin` | The token, encrypted with `safeStorage`; beside it in clear, the account's name and the token's ID, for display | One Cloudflare connection per Windows user, used by all projects |
| This computer: `<userData>/publish-cache/<siteId>.json` | Path → size, time, hash | Can be deleted at any time; the next publish reads every file once |
| This computer: `<userData>/site-staging/` | Generated files of the publish in progress; the state of an unfinished multipart upload | Existing folder. Scene files are not copied into it |
| Cloudflare: the Worker | Website files, versions, tags, the address | |
| Cloudflare: the bucket, only if needed | `big/<hash>/<name>` objects; `studio/index.json` | The index is not reachable from the web: the Worker answers only for `big/` |
| The published site: `config/site-publication.json` | As in the main design: format, files, `siteId`, `revision`, `publishedAt`, `title`, `source.fingerprint` | Public. No account name, account ID, path or token |

Not used: `<userData>/publish-folders.json` (there is no folder).

---

## 8. Security and privacy

**The secret.**

- Kept only in `cloudflare-credentials.bin`, encrypted by `safeStorage`, which on Windows ties it to the Windows user. If `safeStorage` reports that encryption is unavailable, Studio keeps the token in memory for the session only and says so.
- Held in the main process. The renderer gets "connected as {account}" and never the token; no bridge call returns it.
- Sent only to `api.cloudflare.com` and, as a signature, to `<account>.r2.cloudflarestorage.com`. Requests refuse redirects to other hosts.
- Never logged. The `technical` text of a problem is redacted for: `cfut_…` and any 40-character token-like run, `Authorization` headers, the upload session and completion tokens, S3 signatures and access keys.
- The token page asks for three account permissions and nothing else. Studio does not ask for the Global API Key and refuses one if pasted (it is recognisable by not verifying as a token).
- **Disconnect** deletes the file. The panel says that deleting the token in Cloudflare is what stops it working elsewhere.

**What is public, and when.**

- Nothing is reachable while files are uploading. From "Putting it online" on, every file of the tour can be fetched by anyone who has the link, including scene data. K17 says so before the first publish.
- The link is not listed anywhere by Studio. A `workers.dev` link is as secret as its name is hard to guess, which is not very. An own address gets its own certificate, and certificates are published in public logs, so an own address should be thought of as known.
- Storage objects are not public by themselves. The bucket has no public address; the `r2.dev` address stays off; only the tour's Worker reads it, and only under `big/`.
- Earlier versions: Studio switches off Cloudflare's per-version preview addresses on first publish, so an earlier version is reachable only by putting it back. Large files of earlier versions remain fetchable by anyone who kept their exact address, until clean-up removes them.
- The account's Cloudflare address name is part of every link.

**Unpublishing.**

| Action | Effect | Leaves behind |
| --- | --- | --- |
| **Publish changes** after removing something | The new version no longer has it | The earlier versions still do; they are not reachable without a put-back. A removed large file stays fetchable at its old address for at least seven days |
| **Stop publishing to Cloudflare…** | Studio forgets the link | Everything; the tour stays online |
| **Take the tour offline…** | Deletes the Worker (address, website files, all versions), then empties and deletes the bucket | An own address's certificate, which Cloudflare does not delete with it [S31]; the token; the account's address name |
| **Disconnect** | Studio forgets the token | Everything online |

**What Studio refuses.**

- To publish over a Worker that does not carry this tour's tag. A name that holds something else is refused by name; a name that holds another Studio tour needs the named confirmation of the main design.
- To delete a Worker or a bucket that does not carry Studio's tag and this tour's publishing ID, and to delete any object outside `big/` and `studio/`.
- To enable the `r2.dev` address, to change any setting of a zone, to touch DNS records other than through attaching an own address the author typed.
- To upload the publishing record, the launcher, or a file the upload audit flags.
- To store or send the token anywhere but the two Cloudflare hosts.
- To contact any address other than Cloudflare's API and the tour's own address. Nothing in this destination knows of, stores or contacts the owner's own server.

---

## 9. Speed: issues #25 and #26

### 9.1 What Cloudflare changes

| | Present host (as the issues describe it) | Cloudflare, documented | To measure |
| --- | --- | --- | --- |
| Where files come from | One server | Cloudflare's network; website files are served from its edge [S34] | Time to first view, step 10 |
| Protocol | HTTP/2 | HTTP/3 on every plan for a zone [S40]. For `workers.dev` the pages say nothing | Protocol column in the browser, step 8 |
| Compression | None for binary files; text depends on the server's settings | By content type: JSON, JavaScript, CSS, HTML, SVG and WebAssembly are compressed (Zstandard on the free plan, Brotli on Pro and Business, by what the browser accepts). `image/webp` and `application/octet-stream` are not, so WebP textures, `.sog` archives and collision `.bin` files travel as they are [S39]. The page speaks of zones; that website files on `workers.dev` behave the same is an inference | `content-encoding` on `config/tour.json` and a `lod-meta.json`, step 8 |
| Caching in the browser | `no-cache` with validators (`HOSTING.md`) | Default for website files: `max-age=0, must-revalidate` with an ETag [S34], so the same as today unless Studio says otherwise (9.2) | Requests on a second visit, step 10 |
| A stalled download (#26) | Fails the scene | Unchanged in the viewer. Fewer stalls are likely, not certain | The throttled run, step 10 |
| 28 downloads at once (#26) | One HTTP/2 connection to one server | One HTTP/2 or HTTP/3 connection to a nearby edge; multiplexing is the same idea, the path is shorter | The throttled run |
| Range requests | Supported | Website files answer a range request with the whole file [S35]. The viewer never asks for a range; media elements do. Large files served from storage answer ranges properly [S29] | Safari audio, step 8 |

What Cloudflare does not change: the size of the files, the number of requests in a first visit, and the viewer's reaction to a download that stalls. "Smaller files" (#25) and retrying a stalled download (#26) remain viewer and converter work. Two things this design makes possible for them later: a large archive served through the Worker supports ranges, so a viewer could resume it; and collision `.bin` files, which Cloudflare does not compress, could be published already compressed.

### 9.2 Headers Studio sets

In the `_headers` text sent with each version [S34]:

| Paths | Header | Why |
| --- | --- | --- |
| `/assets/*` (the viewer's code, already named by content) | `Cache-Control: public, max-age=31536000, immutable` | Never changes under its name |
| `/_s/*` (scene folders and collision pairs under a name that contains their fingerprint; task CF11) | The same | A returning visitor makes no request at all for scene files. Without this, each of several hundred files costs a round trip to learn that it has not changed |
| `/_big/*` (set by the Worker, with `ETag` and `Accept-Ranges`) | The same | Keys contain the hash |
| `/*` | `X-Content-Type-Options: nosniff` | As the local server does |
| Everything else (`index.html`, `config/`, pages, media) | Cloudflare's default, revalidate every time | They change under the same name |

Content types are sent with each file at upload, from the table the local server already uses (`desktop/server.cjs`): `.js` and `.mjs` as JavaScript, `.json`, `.webp`, `.sog` and `.bin` as `application/octet-stream`.

`/_s/` needs the published paths of scene files to differ from the project's: the folder of a scene is published as `_s/<fingerprint>/…`, and the published `sceneUrls` and `collider` entries point there. It is a transformation of the published copy only, uses fields the viewer reads today, and is its own task so that the destination can ship before it. Until then scene files revalidate, as on the present host.

No zone setting is changed by Studio. On an own address the zone's HTTP/3 switch is the owner's [S40].

---

## 10. Costs

Prices as published on 3 December 2026 [S18] [S19] [S35]:

- Requests for website files: free and not limited; storing them costs nothing.
- Worker requests (here: only fetches of files over 25 MiB): free plan 100,000 a day; paid plan $5 a month including 10 million a month, then $0.30 a million.
- R2: 10 GB stored, 1 million writes and 10 million reads a month free; then $0.015 a GB-month, $4.50 a million writes, $0.36 a million reads. Sending data to visitors is not charged. Deleting is free.
- More than 20,000 files needs the paid plan.

Assumptions: a visit loads the viewer (about 50 requests) and looks at two scenes (about 400 scene files); in tour C a visit opens one of the two 1.5 GB archives on average. The published prices do not charge for volume; nothing read sets a cap on it either, and at the right-hand column's volumes that silence should not be taken as a promise.

**Recommended design, per month:**

| Tour | 100 visits | 10,000 visits | 1,000,000 visits | Needs |
| --- | --- | --- | --- | --- |
| A: 0.5 GB, 2,000 files, none over 25 MiB | $0 | $0 | $0 | Free plan. No storage |
| B: 3 GB, 9,000 files, none over 25 MiB | $0 | $0 | $0 | Free plan. No storage |
| C: 20 GB, 60,000 files, two 1.5 GB archives | $5 | $5 | $5 | Paid plan, for the file count. Storage holds 3 GB (free). 1 million archive fetches are 1 million Worker requests and 1 million reads, inside what is included |

**For comparison, tour B with scene files in storage (4.3):**

| Served | 100 visits | 10,000 visits | 1,000,000 visits |
| --- | --- | --- | --- |
| Through the Worker (400 requests a visit) | $0 | $5 (4 million requests; the free plan's daily limit is about 250 visits) | about $122 ($5 + 390 million requests × $0.30) plus storage reads |
| From a custom domain on the bucket, 90% served from cache | $0 | $0 | about $11 (40 million reads, 10 million free) |

**Where the edges are.**

| Edge | What happens beyond it |
| --- | --- |
| 25 MiB a file | The file goes to storage; storage must be switched on |
| 20,000 files | The paid plan, $5 a month |
| 100,000 files | Not supported by this design (4.3 would be) |
| 100,000 Worker requests a day on the free plan | Only fetches of large files count. Beyond it Cloudflare answers those with an error until midnight UTC [S2]; the rest of the tour keeps working. The paid plan removes the limit |
| 10 GB in storage | $0.015 a GB-month |
| 1 million storage writes a month | Each part of a multipart upload is a write [S18]: a 1.5 GB archive is about 50. Not reachable by publishing |
| 512 MB | Cloudflare's cache does not hold larger files [S38]; a 1.5 GB archive is read from storage on every visit, which costs one read |

The headline: **the owner's present kind of tour costs nothing; the most a tour in this design costs is $5 a month until it is fetched millions of times.**

---

## 11. What this changes in the existing documents

When this design is accepted, `specs/publishing/README.md`, `plan.md` and `mockup.html` change as follows. Nothing else in them is affected.

**`specs/publishing/README.md`**

| Place | Change |
| --- | --- |
| Line 3 and revision note; section 1's destination table | Cloudflare is designed here; its sentence becomes C5 of 6.1 |
| 5.2, Cloudflare column | Sentence (C5). Needs: "A Cloudflare account" (no Git). Launcher: never uploaded; there is no working folder. Limits: 20,000 files on Cloudflare's free plan, 100,000 on its paid plan; files over 25 MB go to storage. Status: designed in `cloudflare/README.md` |
| 5.4 | No change of meaning; "GitHub and Cloudflare always keep them" stays true |
| 5.6, Cloudflare column | Not published: tile → **Connect** → name → **Publish** [`connect`, `setup`]. Publishing: steps K4. Failed, a limit: K33/K34. Failed, no permission: K32. Rows "not enough disk space", "folder changed by hand", "a needed tool is missing", "folder missing or moved": do not apply. New computer: K23. Credentials: K24. New rows for Cloudflare only: still switching (K21), storage off (K31), own address pending (K25) |
| 5.7 | Cloudflare: the version file read from the tour's address, and the live version from Cloudflare's API |
| 5.10 | Replaced by a pointer to this document |
| 5.11 | Title and first line: GitHub only |
| 5.13 | Cloudflare column as in 3.8. `describe()`: account only. A new optional call `remove(record)`. "Shared by all destinations": keeping a website folder as a Git repository is shared by GitHub and tracked local folders, not by Cloudflare |
| 6.1 | C5 changes; C6 goes when built |
| 6.5 | New codes: `storage-off`, `too-many-files`, `rate-limited`, `not-showing`. `{place unchanged}` for Cloudflare is already defined |
| 6.7 | K1 to K6 replaced by K1 to K40 of 6.2 here |
| 7.1 | `places.cloudflare` fields as in section 7 here; two new rows for this computer; `publish-folders.json` is not used by Cloudflare |
| 8.1, 8.2 | The "Cloudflare is specified, not built" row and the "Cloudflare. Nothing was tried." item point here |

**`specs/publishing/plan.md`**

| Place | Change |
| --- | --- |
| Diagram under "Order and risk" | The Cloudflare line becomes the diagram of `cloudflare/plan.md`; it needs A, B, C, D's orchestrator and site listing, G; it does not need F's Git part |
| Task A | The contract gains `connectService`, `disconnectService`, `setOwnAddress`, `removePublished`; `checkPublishSetup` for Cloudflare; `confirm` gains `take-offline`; the stand-in gains Cloudflare's states. Wording keys K1 to K40 |
| Task B | `places.cloudflare` as in section 7 |
| Task C | `readSiteVersion` accepts the recorded `workers.dev` address and listed own addresses |
| Task D | The orchestrator must offer the built site as a **listing** (published path, source file, size, time) without copying scene files, and must not assume a website folder or Git for every destination |
| "Later, under issue #2: Cloudflare" | Replaced by `cloudflare/plan.md` |

**`specs/publishing/mockup.html`**: the states `cf-setup` and `cf-synced` are replaced by those of `cloudflare/mockup.html`; the tile loses "Coming later".

---

## 12. Not verified, and awkward

### 12.1 Not verified

Nothing was run against Cloudflare. By kind:

**From Cloudflare's documentation** (read, not tried): every limit, price and endpoint cited with an `[S…]` reference.

**From Wrangler's source** (what Cloudflare's own client does; not a promise): retry and concurrency behaviour; that uploaded files survive an unfinished session; the metadata of an upload without code; the calls for the account's and a Worker's `workers.dev` setting, including `previews_enabled`; the BLAKE3 hash; the per-file upload path.

**Inference, to be checked in the trial:**

- Cloudflare does not recompute the hash.
- A multi-gigabyte set of website files is accepted and served well. No page gives a total; none promises there is none.
- Requests for website files do not count against the free plan's daily Worker requests. The pages say "free and unlimited"; none mentions the daily limit in the same breath.
- Compression and HTTP/3 apply to website files on `workers.dev`.
- A token made from the template link yields working S3 credentials.
- The three permissions suffice for everything, including creating the account's address name and attaching an own address.
- Files uploaded but not yet deployed cannot be fetched by anyone.
- A Worker's `tags` and a version's message can be written through the upload call and read back.
- The redaction pattern for tokens: only the `cfut_` prefix is documented.

**Not read at all:** Cloudflare's terms of service on what may be served; the `aws4fetch` page (seen in search results only); the OAuth integration page, which would say whether a local redirect is allowed.

**Windows**: `safeStorage` behaviour for a portable build, long paths, and antivirus locks while hashing were not exercised.

### 12.2 Awkward

- **The token paste.** It is the one step where the owner handles a secret. The template link shortens it to two buttons and a paste; it is still a paste. OAuth would remove it (decision 3).
- **The `workers.dev` link** contains the account's address name, is described by Cloudflare as not for critical sites, and cannot be replaced by an own address unless the domain's DNS is on Cloudflare.
- **Two documented things disagree** (module required or not; hash function), and the guide's own example has errors. The API is documented, but thinly.
- **Base64.** The documented upload path sends files as base64, a third more bytes. The first publish of a 3 GB tour sends about 4 GB.
- **One hour.** A session token lasts an hour. Studio has to renew the session silently on slow connections.
- **Range requests** are not answered for website files. If Safari will not play tour audio (step 8), audio and video have to be answered by a small script, which makes every tour with audio have one.
- **The free plan's daily limit applies to large-file fetches**, and Studio cannot see it being hit; visitors would.
- **Switching on storage** is a checkout in the dashboard that Studio can only link to.
- **Put back means two different things**: on GitHub a new version on top; on Cloudflare a switch. The wording hides this; the version lists differ slightly after a put-back.
- **Clean-up deletes remote data** automatically. It is conservative, but it is the one place this destination deletes without being asked (decision 4).
- **Taking a tour offline does not remove everything**: the token, the account's address name and an own address's certificate remain.
- **Cloudflare keeps every published byte** for up to 100 versions as website files, at no charge today. A change in that policy would land here.

---

## 13. Sources

All read on 3 December 2026. "Updated" is the page's own date; "undated" means the page shows none.

| | Page | Updated |
| --- | --- | --- |
| S1 | [Workers static assets: direct uploads](https://developers.cloudflare.com/workers/static-assets/direct-upload/) | 12 Nov 2026 |
| S2 | [Workers limits](https://developers.cloudflare.com/workers/platform/limits/) | 25 Nov 2026 |
| S3 | [Migrate from Pages to Workers](https://developers.cloudflare.com/workers/static-assets/migration-guides/migrate-from-pages/) | 30 Nov 2026 |
| S4 | [Blog: your frontend, backend and database in one Worker](https://blog.cloudflare.com/full-stack-development-on-cloudflare-workers/) | 8 Apr 2025 |
| S5 | [Pages limits](https://developers.cloudflare.com/pages/platform/limits/) | 28 Nov 2026 |
| S6 | [Pages direct upload](https://developers.cloudflare.com/pages/get-started/direct-upload/) | 30 Nov 2026 |
| S7 | [Pages API reference](https://developers.cloudflare.com/api/typescript/resources/pages/), [create deployment](https://developers.cloudflare.com/api/typescript/resources/pages/subresources/projects/subresources/deployments/methods/create/) | undated |
| S8 | [Workers: infrastructure as code](https://developers.cloudflare.com/workers/platform/infrastructure-as-code/) | 19 Nov 2026 |
| S9 | [API: upload Worker module](https://developers.cloudflare.com/api/resources/workers/subresources/scripts/methods/update/) | undated |
| S10 | [API: upload Worker assets](https://developers.cloudflare.com/api/resources/workers/subresources/assets/subresources/upload/methods/create/) | undated |
| S12 | [OAuth applications](https://developers.cloudflare.com/fundamentals/oauth/) (14 Aug 2026), [create your OAuth client](https://developers.cloudflare.com/fundamentals/oauth/create-an-oauth-client/) (10 Nov 2026), [changelog](https://developers.cloudflare.com/changelog/post/2026-06-03-public-oauth-clients/) (3 Jun 2026), [blog](https://blog.cloudflare.com/oauth-for-all/) (24 Jun 2026) | as given |
| S13 | [API token permissions](https://developers.cloudflare.com/fundamentals/api/reference/permissions/) | 26 Nov 2026 |
| S14 | [API token templates](https://developers.cloudflare.com/fundamentals/api/reference/template/) | 20 Apr 2026 |
| S15 | [API token template URLs](https://developers.cloudflare.com/fundamentals/api/how-to/account-owned-token-template/) | 21 Sep 2026 |
| S16 | [Create API token](https://developers.cloudflare.com/fundamentals/api/get-started/create-token/) | 6 Nov 2026 |
| S17 | [API rate limits](https://developers.cloudflare.com/fundamentals/api/reference/limits/) | 25 Aug 2026 |
| S18 | [R2 pricing](https://developers.cloudflare.com/r2/pricing/) | 30 Oct 2026 |
| S19 | [Workers pricing](https://developers.cloudflare.com/workers/platform/pricing/) | 18 Nov 2026 |
| S20 | [R2 public buckets](https://developers.cloudflare.com/r2/buckets/public-buckets/) | 12 Nov 2026 |
| S21 | [R2 limits](https://developers.cloudflare.com/r2/platform/limits/) | 1 Dec 2026 |
| S22 | [R2 S3 API compatibility](https://developers.cloudflare.com/r2/api/s3/api/) | 10 Nov 2026 |
| S23 | [R2 authentication](https://developers.cloudflare.com/r2/api/tokens/) | 1 Oct 2026 |
| S24 | [R2 CORS](https://developers.cloudflare.com/r2/buckets/cors/) | 23 Sep 2026 |
| S25 | [R2 get started](https://developers.cloudflare.com/r2/get-started/) | 12 Nov 2026 |
| S26 | [R2 object lifecycles](https://developers.cloudflare.com/r2/buckets/object-lifecycles/) | 26 Oct 2026 |
| S27 | [R2 upload objects](https://developers.cloudflare.com/r2/objects/upload-objects/) | 30 Nov 2026 |
| S28 | [R2 API reference](https://developers.cloudflare.com/api/resources/r2/) | undated |
| S29 | [R2 Workers API reference](https://developers.cloudflare.com/r2/api/workers/workers-api-reference/) | 30 Nov 2026 |
| S30 | [R2 with aws-sdk-js-v3](https://developers.cloudflare.com/r2/examples/aws/aws-sdk-js-v3/) (26 Oct 2026); [R2 with aws4fetch](https://developers.cloudflare.com/r2/examples/aws/aws4fetch/) (not read) | as given |
| S31 | [Workers custom domains](https://developers.cloudflare.com/workers/configuration/routing/custom-domains/) | 12 Nov 2026 |
| S32 | [API: attach Worker domain](https://developers.cloudflare.com/api/resources/workers/subresources/domains/methods/update/) | undated |
| S33 | [workers.dev](https://developers.cloudflare.com/workers/configuration/routing/workers-dev/) | 6 Nov 2026 |
| S34 | [Static assets: headers](https://developers.cloudflare.com/workers/static-assets/headers/) | 12 Nov 2026 |
| S35 | [Static assets: billing and limitations](https://developers.cloudflare.com/workers/static-assets/billing-and-limitations/) | 12 Nov 2026 |
| S36 | [Rollbacks](https://developers.cloudflare.com/workers/versions-and-deployments/rollbacks/) | 19 Nov 2026 |
| S37 | [Version skew and static assets](https://developers.cloudflare.com/workers/versions-and-deployments/version-skew/) | 12 Nov 2026 |
| S38 | [Default cache behaviour](https://developers.cloudflare.com/cache/concepts/default-cache-behavior/) | 14 Sep 2026 |
| S39 | [Content compression](https://developers.cloudflare.com/speed/optimization/content/compression/) | 25 Nov 2026 |
| S40 | [HTTP/3](https://developers.cloudflare.com/speed/optimization/protocol/http3/) (14 Aug 2026); [Workers protocols](https://developers.cloudflare.com/workers/reference/protocols/) (19 Nov 2026) | as given |
| S41 | [Workers Cache](https://developers.cloudflare.com/workers/cache/) (28 Nov 2026); [Cache API](https://developers.cloudflare.com/workers/runtime-apis/cache/) (29 Oct 2026). Read and not used: enabling the Worker's cache makes requests for website files chargeable | as given |
| S42 | [Partial (CNAME) setup](https://developers.cloudflare.com/dns/zone-setups/partial-setup/) | 15 Oct 2026 |
| S43 | [Static assets: routing for static sites](https://developers.cloudflare.com/workers/static-assets/routing/static-site-generation/) | 25 Aug 2026 |
| S44 | [API: account details](https://developers.cloudflare.com/api/resources/accounts/methods/get/) | undated |
| S45 | Wrangler source, `cloudflare/workers-sdk`, branch `main`: `packages/wrangler/package.json`, `packages/wrangler/src/cli.ts`, `packages/wrangler/src/r2/constants.ts`, `packages/wrangler/src/pages/upload.ts`, `packages/deploy-helpers/src/deploy/helpers/assets.ts`, `…/create-worker-upload-form.ts`, `packages/deploy-helpers/src/triggers/subdomain.ts`, `packages/workers-utils/src/asset-hash.ts` | read 3 Dec 2026 |

Checked against the facts given in the brief: all hold. One addition matters: a domain that is not on Cloudflare can be given a partial setup only on the Business and Enterprise plans [S42], so "a domain not on Cloudflare needs a partial setup" means, in practice, "move its DNS to Cloudflare or do without an own address".

---

## 14. Decisions for the owner

| # | Decision | Recommendation | The alternative |
| --- | --- | --- | --- |
| 1 | What the tour is on Cloudflare | **One Worker with website files; storage only for files over 25 MB.** Free for the present kind of tour, one address, no CORS | Scene files always in storage (the split of issue #2's research). More moving parts, and either a per-request charge or a domain on Cloudflare (4.3). Taken only if the trial says website files cannot carry the tour |
| 2 | Workers or Pages | **Workers.** Where Cloudflare is going; documented upload; one address for large files | Pages, which alone allows an own address when the domain's DNS stays elsewhere. Worth it only if an own address matters and the DNS will not move |
| 3 | How Studio connects to the account | **A token, created from a pre-filled Cloudflare page and pasted once.** Can be built and relied on now | OAuth sign-in in the browser, no paste. Possible since June 2026, but someone must register and maintain a public client, and large files have no upload path with it yet. A good second step |
| 4 | Old large files in storage | **Studio removes those that none of the newest ten versions uses, after seven days.** Storage does not grow without bound | Never delete; show the size and a **Remove unused files…** button. Safer, one more control, and storage grows with every re-import of a large scene |
| 5 | Removing a tour from the internet | **Studio offers Take the tour offline…**, with the name typed to confirm. A public site needs a quick way down | As with GitHub: Studio deletes nothing and links to Cloudflare. Consistent, but two dashboards and several clicks at the moment someone wants it gone |
| 6 | The first build's limit | **Up to 100,000 files; beyond that "too many files for Cloudflare".** Covers a tour of about eighty streamed scenes | Build scene-files-in-storage as well, for tours beyond that. Not needed by any tour described so far |
| 7 | The address | **Start with the Cloudflare link; add an own address when the domain is on Cloudflare.** Nothing to decide before the trial's first step shows where the domain's DNS is | Move the domain's DNS to Cloudflare first, so the tour is at an own address from the start |
