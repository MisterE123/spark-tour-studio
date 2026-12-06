# Publishing to Cloudflare: research and design

Design for GitHub issue #2 ("Cloudflare"), raised to high priority. It replaces section 5.10 of `specs/publishing/README.md` and tasks CF1 to CF4 of `specs/publishing/plan.md`. No application source is changed by this document, no Cloudflare resource was created, and **nothing here has been tried on a real account**: every statement about Cloudflare is either from its documentation, from Wrangler's source, or an inference, and is marked as such. Section 12 lists what is unverified; `trial.md` turns each item into a step.

| File | What it is |
| --- | --- |
| `README.md` | This document: findings, the design, wording, decisions |
| `plan.md` | Build tasks, replacing CF1 to CF4 |
| `trial.md` | The ninety-minute trial on the owner's account, with what each result decides. The small upload script it needs is printed inside it; it is not part of Studio |
| `mockup.html` | The Cloudflare states of the Publish panel. Open it in a browser; no network |

All Cloudflare pages were read on **3 December 2026**. Section 13 lists each page with its own "last updated" date. `[S12]` in the text points into that list. "Wrangler source" means the `main` branch of `cloudflare/workers-sdk` as read on the same day (Wrangler 4.170.0). "API schema" means Cloudflare's published OpenAPI file (`cloudflare/api-schemas`, `openapi.json`, `main`, read the same day) [S59]: it names every endpoint and the token permissions each accepts, but says little about behaviour.

**Second review, 3 December 2026.** A second engineer checked this document against the owner's seven requirements, re-read the pages the architecture rests on, and corrected what had changed or was wrong. Section 12.3 lists every correction.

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
16. [Own address and a new name, as built (issue #51)](#16-own-address-as-built-issue-51)

---

## 1. Summary for the owner

**What you get.** A third destination in the Publish panel. Choose Cloudflare, connect your account once, and Studio leads you through the few choices there are, ending in one recommended setup with its reason and its monthly cost. Press **Publish**. The tour is then served from Cloudflare's network at a link such as `https://harbour-tour.harbour-museum.workers.dev/`. Updating sends only the files that changed; a change to one bubble's text sends two small files. Every publish is kept as a version on Cloudflare, and **Put back** switches to an earlier one in seconds without uploading anything. A second view, **Your tours on Cloudflare**, lists everything Studio has published to the account, what each holds and roughly costs, and lets you take a tour down, delete it, or get back inside the free allowance. Unlike the GitHub destination, this one needs no Git, no website folder on your disk, and no second copy of the tour.

**Your domain.** Its DNS is not on Cloudflare and will not move, so the tour gets a different address. Section 2.5 ranks the ways. In short: start with the address Cloudflare provides, which is free and works at once; if you want your own name on it, the practical way is a second domain kept at Cloudflare just for tours, for the price of a domain a year, on which Studio gives every tour its own address without further work. An address on your present domain through a single DNS record exists only on Cloudflare's older product (Pages); it is described, costed as an extra piece of work, and is an optional step of the trial so you can decide having seen it.

**What you must do once.**

1. Have a Cloudflare account (free).
2. Create an access token for Studio. Studio opens the Cloudflare page with the permissions already filled in; you press two buttons there, copy the token and paste it into Studio.
3. Read a short notice and press **I understand** (once per Cloudflare account connected; it stays under Details afterwards). Its wording is K50 in section 6.3; it restates the MIT licence in plain words and adds nothing to it.
4. Only if a tour contains a file larger than 25 MB (a single `.sog` scene or object archive): switch on Cloudflare's storage (R2) in your account, which is a checkout even though there is a free allowance.

**Which setup Studio recommends.** Studio measures the tour and asks at most two questions, then shows one card (5.5):

| Tour | Recommended | A month |
| --- | --- | --- |
| One small or medium tour (up to 20,000 files, nothing over 25 MB) | **Free**: the tour on Cloudflare's own address | $0 |
| Many tours on one account | **Free** while each tour stays under 20,000 files and there are fewer than 100 Studio tours and other Workers together; one tour per Worker, so each can be updated, put back or deleted alone | $0 |
| A large tour (over 20,000 files, or `.sog` archives over 25 MB), or more than 100 tours | **Paid**: Cloudflare's Workers plan, plus storage for the archives | $5, plus storage beyond 10 GB at $0.015 a GB |

**What it costs.** A tour made of streamed scenes, which is what your present tour is, costs nothing at any number of visits, as far as Cloudflare's published prices go. A tour with more than 20,000 files, or more than 100 tours on one account, needs Cloudflare's paid plan at $5 a month. A tour with `.sog` archives uses storage, free up to 10 GB across the account. Paying buys room, not speed: no plan below Enterprise makes a website file arrive faster. Section 10 has free and paid side by side for three example tours.

**Would storage (R2) be faster?** No. Files that fit as website files are served from the Cloudflare location nearest the visitor on every plan. Cloudflare documents that a website file is fetched from its store on the first request at a location, kept there, and fetched from a nearby location's copy by other locations (tiered caching) [S58]. Storage sits in one region; without a domain on Cloudflare a file in storage is read from that region on every request, and no plan below Enterprise caches a file over 512 MB anywhere. Storage is for what cannot be a website file. Section 2.9 has the evidence; the trial measures both on your real tour, because the documentation cannot give timings.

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
| Files per site | 20,000 free, 100,000 paid (Wrangler 4.34 or later) [S2] | 20,000 free; 100,000 on "paid plans (Pro, Business, Enterprise)" with the project setting `PAGES_WRANGLER_MAJOR_VERSION=4` [S5]. The page does not say whether Workers Paid counts as such a plan; the Pages upload page still says 20,000 [S6] |
| Total size | No limit stated [S2] | No limit stated [S5] |
| Upload without Wrangler | A written guide with three calls [S1] | Endpoints appear in the API reference (upload token, check missing, upload, create deployment) with almost no description [S7]; the product page documents only Wrangler and drag and drop [S6] |
| Versions and rollback | Each upload is a version; the newest 100 and any deployed version are kept, others for 30 days; only the newest 100 can be deployed [S2] [S36]. A version can be deleted through the API (API schema: Delete Worker Version, Workers Scripts Write) [S59] | Deployments, the newest 100 kept [S5]; rollback endpoint [S7] |
| Preview addresses | Yes [S3] | Yes [S3] |
| Headers and redirects files | `_headers`, `_redirects`, same limits [S2] [S34] | The same [S5] |
| Default address | `<name>.<account subdomain>.workers.dev` [S33] | `<project>.pages.dev` |
| Own address | Only a hostname of an active zone on Cloudflare; a hostname that already has a CNAME record is refused [S31] | Also a subdomain of a domain whose DNS is elsewhere: add it to the project first, then one CNAME record at that provider; the record alone gives error 522; the apex still needs Cloudflare's nameservers [S46]. 100 own addresses a project on Free, 250 Pro [S5] |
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

The guide has faults that an implementer should know of (re-read 3 December): its curl samples use 26-character hashes although the text says 32; one JSON sample is missing a colon; the prose names no hash function, so SHA-256 appears only as the example's own choice; the prose does not name the multipart field names (the example implies the hash); every example includes a code module, and nothing addresses a Worker with website files only; and the prose ends with the single `PUT` of the script while the code example makes a version and then a deployment as two calls [S1]. Both final routes exist in the API schema [S59]; Studio uses the two-call route (make the version, then deploy it), because it lets "Putting it online" be a separate, fast step after everything is verified as uploaded, and is the same call as put back.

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

- **Template links.** A dashboard address can carry the permissions and a name, so the form opens already filled in; the person still presses the buttons [S15]. Keys exist for exactly what Studio needs: `workers_scripts`, `workers_r2`, `account_settings`. There are two forms: a **user token** link (`dash.cloudflare.com/profile/api-tokens?permissionGroupKeys=…&accountId=*&zoneId=all&name=…`), and an **account token** link (`dash.cloudflare.com/?to=/:account/api-tokens&permissionGroupKeys=…&name=…`), which asks the person to choose an account when they have several, and which shows a notice naming any permission it could not apply where the user form drops it silently [S15]. An account token belongs to the account and keeps working if the person who made it leaves the account [S23]. **Studio opens the account token link**: it settles "which account" in Cloudflare's own page, and a missing permission is visible there. It accepts a user token too (the "by hand" path), and tells the two apart by which verify call succeeds (`GET /user/tokens/verify` or `GET /accounts/{a}/tokens/verify`, both in the API schema [S59]). Whether a person who is not an administrator of the account may create an account token was not found; trial step 3 records it.
- **Permissions Studio asks for**, all at account level: **Workers Scripts: Edit** (create and deploy the tour; attach an own address, per the endpoint's own list [S32]), **Workers R2 Storage: Edit** (buckets and objects), **Account Settings: Read** (find the account). The permissions page shows the same permissions as "Edit" in one table and "Write" in another [S13]; the dashboard's wording is checked in the trial. No zone permission and no user permission is asked for. Cloudflare's Workers authorization page says adding or removing a Custom Domain also needs Workers Routes Write on the zone [S65] [S66]; **on 5 December 2026 the owner attached an own address on a zone active in his account with a token made by Studio 1.27.0** (these three permissions, no zone permission), so that statement did not apply there and Studio does not ask for it (section 16.2). Cloudflare's own "Edit Cloudflare Workers" template asks for more: Workers KV, Workers Tail, Workers Routes on zones, user details and memberships [S14].
- **Creating it by hand** (if the link fails): My Profile → API Tokens → Create Token → start from scratch → add the three permissions → Continue to summary → Create Token; the secret is shown once [S16]. New tokens start with `cfut_` so that scanners can recognise them [S16].
- **Checking a token**: `GET /user/tokens/verify` [S16]. **Finding the account**: listing the accounts the token can see; the account details call names Account Settings Read among the permissions it accepts [S44].
- **S3 credentials for R2** come from the same token: the access key ID is the token's ID and the secret is the SHA-256 of the token's value [S23]. The page introduces this with "when you create a token via the API"; that a token made from the template link in the dashboard behaves the same is an inference, checked in trial step 9.
- **OAuth.** Since 3 June 2026 anyone can register an OAuth client: private clients work for members of the registering account, public ones for everyone after the client's web domain is verified with a DNS record and a name, logo and address are supplied; desktop clients use the authorization-code flow with PKCE and no secret; scopes carry the names of token permissions [S12]. This would give the "your browser opens, Studio never sees a password" sign-in that the present wording (K1) promises. Re-read on 3 December: clients can be registered by an account's Super Administrator or Administrator, are private (members of that account only) until made public, which is permanent and needs a name, logo, address, scopes and a TXT record proving the client's web domain; desktop clients use PKCE with no secret; device-code sign-in is not supported [S12]. Three things stand in the way today: the pages read still do not say whether a redirect to a local port or a custom scheme is allowed; an OAuth sign-in yields no token ID and secret from which to derive S3 credentials, so large files would have no documented upload path; and a public client needs a web domain and upkeep by whoever distributes Studio. OAuth is the better experience later; the token is what can be built and relied on now. Decision 3.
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
| 5 | **A subdomain of the present domain through Cloudflare for SaaS** | `https://tour.example.com/` | Needs option 2's domain on Cloudflare anyway (the "SaaS zone"), switches on Cloudflare for SaaS there, then one CNAME at the present provider per address | Would add each hostname as a custom hostname and route `*/*` on the SaaS zone to one Worker that picks the tour by hostname [S61] | Everything, but every request then runs that Worker, so website files stop being free requests | 100 hostnames free on Free, Pro and Business zones, then $0.10 each a month [S60]; Worker requests as in 10. **Out**: option 2 with a step more, and it turns free requests into paid ones |
| 6 | **The present domain as a partial (CNAME) zone** | `https://tour.example.com/` | Moves nothing, but needs the Business plan or above [S42] | As option 2 | Everything | A Business zone plan. **Out** for this purpose |
| 7 | **The bucket's own `r2.dev` address, or signed storage links** | `https://pub-….r2.dev/…` | Nothing | Could switch it on | Storage only | `r2.dev` is rate-limited, uncached and documented as for development only [S20]; signed links expire (at most seven days in the S3 interface). **Out** for production |

Details of option 1, the Cloudflare-provided address:

- The tour's part is the Worker's name: letters, digits and hyphens, at most 63 characters, not starting or ending with a hyphen [S33]. Studio uses lower case only. It is unique within the account, not across Cloudflare, and is fixed when the tour is created: a different name is a new tour at a new link.
- The account's part is chosen once per account, is part of every tour's link and so is public, and can be changed in the dashboard (Workers & Pages → "Your subdomain" → Change), which changes every link at once [S33].
- Cloudflare describes `workers.dev` as meant for personal and non-critical sites and recommends an own domain for production; its Browser Integrity Check cannot be switched off there, which turns away some scripted clients before they reach the tour [S33]. For a person with a browser it is an ordinary HTTPS address.
- A Pages project's address would be `<project>.pages.dev`, one name, no account part [S46].

**Can scene files in storage be served in production without a zone at all?** Only through code that reads the bucket. The routes, compared:

| Route | Address | Per request | Edge cache | Verdict |
| --- | --- | --- | --- | --- |
| **The tour's own Worker with an R2 binding**, answering `/_big/…` | The tour's `workers.dev` address (or an own address later) | One Worker request and one storage read (Class B). Free plan: 100,000 Worker requests a day for the account, then error 1027 until midnight UTC; paid: 10 million a month included, then $0.30 a million [S2] [S19]. Reads: 10 million a month free, then $0.36 a million [S18] | None by default: each request goes to the bucket's region | **Recommended**, for the few files over 25 MiB only. Same origin as the tour, so no CORS; answers range requests [S29] |
| The same Worker with **Workers Cache** switched on | As above | Every request to the Worker becomes a billed request, **including website files, which are otherwise free**; cache hits use no CPU [S41] | Yes, tiered, keyed by path and version, also on `workers.dev`; at launch every account gets the Free plan's size limit, 512 MB [S41] [S62] [S38] | **Not used**: it makes every scene file a charged request, and does not cache a 1.5 GB archive anyway |
| A **Pages Function** reading the bucket | `<project>.pages.dev`, or a CNAME subdomain (option 3) | Counts against the Workers request allowance like a Worker [S5] | As for a Worker | Only with the Pages host (decision 2) |
| `r2.dev` or signed links | Option 7 | — | No | **Out** |

So in the recommended design storage carries only what cannot be a website file, and scene folders stay website files, which are free and edge-cached (2.9).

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
| Does the token's Workers permission suffice to create the account's `workers.dev` name? (The API schema says yes [S59].) Attaching an own address on a zone is not in the trial, which has no zone; it is in the release gate (plan CF14) | Setup wording and token contents | 4 |
| Can the account token link be used by the owner, and does it ask for the account? | Connect screen | 3 |
| Scene files in storage through the Worker against scene files as website files: cold and warm fetch time, range answers, CORS for another origin, from the real viewer | Decision 1, and 4.3 if the trial goes the other way | 9, 10 |
| Is first view faster than the present host, also on a slow connection? | The point of the exercise | 10 |
| Can Studio label versions (annotations) and read them back? Does a republish after a one-line change send one small bucket? | Version list on a second computer; the "only what changed" target | 11 |
| Does a rollback switch quickly, and do storage files stay consistent with it? | Put back | 13 |
| A subdomain of the owner's domain by one CNAME record (Pages), if he chooses | Decision 2 | 12 (optional) |

### 2.9 "Would storage (R2) be faster?" What a visitor's download goes through

| Route | Where the file comes from | Edge cache | Limits on that cache | Protocol and compression | Needs |
| --- | --- | --- | --- | --- | --- |
| **Website file** on the Cloudflare address or an own address | The first request at a location is fetched from Cloudflare's asset store and kept at that location; a location that lacks it can take it from a nearby location's copy through tiered caching instead of the store [S58]. Answers carry a cache status of hit or miss, which Cloudflare calls approximate [S34]. Where the store itself is, is not documented | Yes, Cloudflare's own, tiered, no setting, any plan | 25 MiB a file is the product's limit | Compression by content type [S39]. HTTP/3 is a switch of a zone, on every plan [S40]; for the Cloudflare address nothing is stated (trial step 8) | Nothing. Free plan |
| **Storage through the tour's Worker**, Cloudflare address | The bucket's region, on every request | None, unless Workers Cache is switched on, which makes every request to the Worker billed, website files included [S41] | 512 MB under Workers Cache [S62] | As above | Nothing, but each request is a Worker request |
| **Storage through the tour's Worker**, own address | The bucket, unless the Worker stores answers in the edge cache, which works on custom domains; that cache is per location, not shared between locations, and holds nothing over 512 MB [S41] [S2] | Possible, per location | 512 MB | As above; HTTP/3 by the zone's switch | A domain on Cloudflare |
| **Bucket on its own address** | The edge cache when the file is in it; otherwise the bucket's region | Yes, for some endings by default: `.webp`, `.bin`, `.mp3` are cached; `.json`, `.sog` and HTML are not, until a cache rule says so [S20] [S38] | 512 MB on Free, Pro and Business; 5 GB on Enterprise [S38] | Zone features apply | A domain on Cloudflare; a cache rule; a CORS policy |

What sits between locations: **Smart Tiered Cache** lets edge locations ask one upper location near the origin before the origin itself; it is included on every zone plan, is switched on per zone, and Cloudflare recommends it for buckets [S48] [S20]. **Cache Reserve**, a paid store that keeps cached files longer, is passed over by requests to a public bucket's address [S49], so it buys nothing here. Both need a zone.

What this means:

- **Time to first view** is made of the viewer's code, the tour's data and the first scene's coarse files. All fit as website files. No route through storage has fewer steps than a website file, and without a zone every route through storage has more.
- **Time to full detail** is several hundred scene files. As website files they are edge-served. From a bucket they are equally fast once cached at the visitor's location and slower on the first request there, most of all for a visitor far from the bucket's region.
- **A 1.5 GB archive** is over 512 MB, so no plan below Enterprise caches it anywhere: it always comes from the bucket's region. Storage is the only place it can be, not a faster place.
- **Paying** changes none of this. The $5 plan raises limits; a paid zone plan changes the default compression method [S39] and nothing this design depends on.

**The presentation pattern for "would storage be faster?"**: the setup's comparison (5.5) gives the answer as one plain line per route ("Served from the Cloudflare location near the visitor" / "Read from one storage region on each visit") and never asks the author to choose a delivery method; the answer above is behind **Why?**.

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
| Deploys | No limit on deploys, uploads or versions per day is listed [S2]. Versions: the newest 100 and the deployed one are kept, others for 30 days [S2] | |
| Pages projects (only if decision 2 adds Pages) | 100 an account, "not routinely increased"; 500 Git builds a month on Free (direct uploads are not builds) [S5] | Everything else on Pages |
| A domain on Cloudflare (option 2) | 100 own addresses on Workers per zone [S2] | Other Workers on the zone |

**How Studio knows what is its own.** Three marks, and the rule that all that apply must agree before Studio lists a thing as a tour or changes it:

1. On the Worker: the tags `3dgs-studio` and `site-<siteId>`, written with every upload.
2. In the published site: `config/site-publication.json` with the format name `spark-tour-site` and the same `siteId` (the existing mark of a Studio website).
3. In the bucket: `studio/marker.json` with the same `siteId` and the Worker's name.

A Worker without the tags is never listed, never offered, never changed. A bucket is touched only when its name is the one recorded for the tour and its marker agrees. Nothing is recognised by name alone.

Listing by mark is one call: the API schema gives List Worker Scripts a `tags` filter (`tags=3dgs-studio:yes`) [S59]; Studio then checks marks 2 and 3 for each result before showing it. A name that is already taken by a Worker without the tags is reported as "used for something else" and never offered.

**An account that already hosts other sites.** Nothing in this design lists, changes or counts as its own anything without the marks. Its effects on the rest of the account are the shared limits above (Workers per account, the free plan's daily Worker requests, the storage allowance, API calls) and the account's `workers.dev` name, which Studio creates only if the account has none and never changes. The management view (5.6) states the shared limits as "{n} of 100 Workers in this account are used, {m} of them by Studio tours".

**A second computer, or Studio installed again.** Connecting the account is enough: Studio lists the Workers that carry its tag (**Your tours on Cloudflare**, 5.6). A project that has a publishing record finds its tour by `siteId`. A project without one is offered the list to connect to, with a pasted link as the other way in.

### 2.11 Free and paid, each as a first choice

| What | Cloudflare's name, price | What it buys | Studio does | The one thing the user does in Cloudflare |
| --- | --- | --- | --- | --- |
| **Free** | Workers Free; R2's free allowance | Tours of up to 20,000 files each, 100 tours, unlimited visits to website files; 10 GB of storage for files over 25 MB; 100,000 large-file fetches a day | Everything | Nothing; or, for a tour with a file over 25 MB, switch storage on once (R2 → Overview → checkout [S25]) |
| **More room** | Workers Paid, $5 a month for the account [S19] | Tours of up to 100,000 files; 500 tours; no daily limit on large-file fetches (10 million a month included) | Detects the need before sending; retries after the user returns | Workers & Pages → plans → choose the paid plan; a payment method |
| **More storage** | R2 beyond its allowance, $0.015 a GB-month [S18] | Large files beyond 10 GB in total | Shows what each tour stores; removes what no kept version uses | Nothing more once storage is on; billing follows use |
| **An own name, and the zone's features** | A domain at Cloudflare, yearly | The tour's address on a domain of the user's; the zone's HTTP/3 switch; Smart Tiered Cache; edge caching of large files up to 512 MB from a bucket address (4.3) | Attaches an address to each tour | Register domains → Purchase [S47] |
| Not needed | A paid zone plan (Pro, Business) | A different default compression method [S39]; usage e-mails [S50]. Nothing this design uses | — | — |
| No use here | Cache Reserve | Passed over for bucket addresses [S49] | — | — |
| No use here | Workers Cache | Edge caching of what a Worker returns, at the price of making every request billed, website files included [S41] | — | — |
| No use here | Argo, Pro or Business zone plans "for speed" | They act on traffic between Cloudflare and an origin server or on zone settings; a website file has no origin server. Not read in detail, so stated as an inference | — | — |

Useful to someone who wants to stay free or capped, and all in Cloudflare's dashboard (Billing → Spend Management), not in Studio: budget alerts by e-mail, and a spending limit for Workers (not R2) that blocks the product's operations until the next period when reached; Cloudflare says blocking is not instant and does not guarantee a maximum invoice [S50]. The management view links there from **Stop paying…**.

### 2.12 What the API can report about use and cost

Studio's token has three permissions: Workers Scripts Edit, Workers R2 Storage Edit, Account Settings Read. What that allows, from the API schema [S59] unless another source is given:

| Studio wants to show | Available with the three permissions? |
| --- | --- |
| Which tours exist, their addresses, versions, last publish | **Yes**: List Worker Scripts with the `tags` filter; versions, deployments, attached own addresses (List Worker Domains) |
| Files and bytes at the web address | **Not from the API**; no call totals a Worker's website files. Studio reads them from the version file it wrote into each tour (`config/site-publication.json` lists every file and size) |
| Bytes and objects in storage | **Yes**: per bucket from Studio's index and by listing the bucket (listing is a Class A operation [S18], so Studio lists only when the author opens the view); for the whole account, Get Account-Level Metrics, which "may not immediately reflect the latest data" |
| Requests and visits | **No.** Request figures are in the analytics (GraphQL) interface, which needs Account Analytics Read. Not asked for in the first build; whether free website-file requests are counted there at all was not found |
| What the account is charged, which plan it is on | **No.** The Billable Usage API (live for self-serve accounts since August 2026) returns usage and cost per product and period, and List Subscriptions returns the plans; both need **Billing Read** [S65] [S59]. Its figures are for the whole account, per product, not per Worker, so they could not be split between tours anyway. Studio does not ask for billing permissions in the first build: a publishing tool should not see an account's payments by default. Studio learns "the paid plan is needed" from its own count and "the paid plan is missing" from Cloudflare refusing. Decision 8 asks whether to offer Billing Read as an optional extra that shows Cloudflare's own month-to-date figure in the view |
| Cancelling a subscription | **Not with Studio's token.** The API schema has Delete Subscription with Billing Write; Cloudflare's billing guide describes cancelling only in the dashboard (Billing → Subscriptions → Cancel; some products must first be switched off, some are cancelled by moving to the Free plan; effective at the end of the period, no refund) [S52]. Which subscriptions the API call accepts is not documented. Studio sends the author to the dashboard for every cancellation |
| Deleting an earlier version | **Yes**: Delete Worker Version (Workers Scripts Write). Whether it frees anything that is charged: no, website files are not charged; it only shortens the list |
| Deleting a tour, its storage | **Yes**: Delete Worker; Delete Objects and Delete Bucket (free operations [S18]) |
| Taking a tour down without deleting | **Yes**: switch its `workers.dev` address off (Update Worker Script Subdomain) and detach its own addresses (Detach Worker Domain) |

So the estimate Studio shows is built from what it knows (bytes stored, file counts, which tours need the paid plan), states what it cannot know (visits; anything else on the account), and links to Cloudflare's billing pages for the real figure (Billing → Billable usage, Billing → Subscriptions [S50] [S52]).

### 2.13 Other things an author may want

**A password or e-mail gate on a tour. Later.** Cloudflare Access can put a sign-in in front of one Worker on all its addresses, switched on from the Worker's settings or through the API; the account must have Zero Trust switched on, and a policy can admit named e-mail addresses or a whole e-mail domain, with a one-time code sent by e-mail [S53]. Zero Trust's Free plan covers 50 users; beyond that it is $7 a user a month [S63]. Creating the protection needs a further token permission (Access: Apps and Policies Write in the API schema [S59]) and a design for who is let in and how they are told. It is a real wish with a short path, so the management view keeps a row free for "Who can open it", but the first build ships without it.

**A domain bought through Cloudflare. First build, as an address the author brings.** Registering takes a verified e-mail address, contact details and payment in Cloudflare's checkout; every domain registered there uses Cloudflare's nameservers, so it is a zone on Cloudflare from the start and option 2 of 2.5 applies [S47]. The API schema has registrar calls, including creating a registration [S59], but a purchase belongs in Cloudflare's own checkout: Studio links to **Register domains** and, once the domain is in the account, attaches tour addresses on it. Buying from inside Studio: **out**.

**Visit counts. Later.** Web Analytics counts page views and load times. For a site that is not behind a zone it needs a small script in each page, copied from the dashboard [S54]; the API schema has calls to create a Web Analytics site (Account Settings Write) [S59], so Studio could do it, at the cost of a broader token and of adding a third-party script to every published tour, which visitors' privacy notices would have to mention. That is the owner's choice, not a default; the first build links to Cloudflare's own pages instead.

**Where storage lives. Later, as an automatic hint only.** A bucket can be given a location hint when it is made (`wnam`, `enam`, `weur`, `eeur`, `apac`, `oc`), honoured on a best-effort basis and only at first creation of that name; a jurisdiction (`eu`, `us`, `fedramp`) guarantees where data stays and can never be changed afterwards [S64]. In this design storage holds only files over 25 MiB, so its location affects only those. The first build leaves the location to Cloudflare; a later build may pass the hint nearest the author. A jurisdiction choice is **out** until someone needs it.

**Protection against hotlinking or scraping of scene files. Out.** The zone features for this need a zone; on the Cloudflare address there is only the fixed Browser Integrity Check [S33]. A Worker could check the `Referer` of scene requests, but every scene file would then run the Worker and become a charged request (2.5), and a `Referer` is easy to fake. A public tour's files are public to anyone with the link; a gate (Access, above) is the honest answer for a tour that must not be copied.

**Taking a tour offline on a date. Later.** Nothing in Cloudflare does this by itself, and Studio is not running on that date. It can be built: the tour's Worker gets a few lines that answer the start page with "This tour is no longer available" after a date, with `run_worker_first` limited to the start page so only that one request per visit runs the Worker [S35]. Scene files would remain fetchable by anyone who kept their addresses until the tour is deleted. The first build offers **Take down** in the management view, by hand.

**Moving a tour here from GitHub hosting or from one's own server. First build, no extra code.** There is nothing to move: publishing the project to Cloudflare makes the tour there, and the other place keeps what it has until the author stops or removes it. Section 5.12 of the main design already lets a project use several destinations. The guided setup adds one sentence when another destination is in use: "Your tour stays where it is now. When you are happy with the Cloudflare address, change your links." Studio says nothing about the author's own server.

### 2.14 How to present the choices: the pattern chosen

Sources: progressive disclosure shows the few options most people need first and the rest only on request, which helps newcomers avoid mistakes, provided the split is right and the way to the rest is obvious; a sequence of steps suits choices that are distinct and loosely connected, and suits badly choices people must go back and forth between [S55]. One question to a page, asked only if the answer is needed, with what is already known carried forward and not asked again [S56]. Say what to expect before it happens, and prevent a costly mistake before it is made [S57].

The pattern chosen is **recommend one, with its reason and its price; alternatives one click away**:

1. Studio answers what it can itself (how big the tour is, whether any file is too large) and shows those as facts, not questions.
2. It asks only what it cannot know, one question at a time, each with the consequence written beside each answer. There are at most two such questions (5.5).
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
| Putting it online | The version carries the completion token, asset settings with the `_headers` text, tags `3dgs-studio` and `site-<siteId>`, a message with the revision; with storage, also the script and the bucket binding. First publish: one call creates the Worker with this version and deploys it, then the `workers.dev` address is switched on and preview addresses off. Later publishes: the version is made, then deployed, as two calls (2.2) | First time `PUT /accounts/{a}/workers/scripts/{name}` and `POST …/scripts/{name}/subdomain`; afterwards `POST …/scripts/{name}/versions` then `POST …/scripts/{name}/deployments` |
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
| `remove(record, {how})` (new, optional in the contract) | `how`: `take-down` (address off), `delete-versions`, `delete` (Worker and bucket). Each only after its confirmation (5.6; decision 5) |
| `inventory()` (new, optional) | The management view's list: every Worker carrying Studio's marks, with the figures of 5.6 |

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
3. **The notice** [`notice`], once per account connection (5.7). Nothing has been created on Cloudflare yet; connecting only read the account.
4. **The guided setup** [`guide`, `guide-domain`, `guide-paid`, `compare`], 5.5. Ends on one recommendation card; **Use this setup** goes to the name.
5. **Name** [`setup`]. Connected line K14. Field K2, checked as typed (K15: free / holds this tour → **Connect to that tour** / holds something else / not allowed) [`setup-taken`, `setup-other`]. Only on an account without a Cloudflare address: field K16 [`setup-first-address`]. One line saying what goes where: K3a when everything is a website file, K3b when some files go to storage [`setup-storage`]. The public notice K17. **Publish · About {size}** and the existing line G19.
6. **Publishing** [`progress`]. Steps K4; beside **Stop**, K18. If Cloudflare asks Studio to wait, the line K19 appears under the active step and the upload continues by itself.
7. **Finished** [`synced`]. K5: headline, sentence, the link with **Copy link**, **Open tour**.

Three actions for a returning author with a token: choose the tile, check the name, **Publish**. The notice and the guided setup are not shown again for a second tour on the same account; the recommendation card is, in one line, when the new tour needs something the first did not (storage, or the paid plan).

### 5.3 Afterwards

| State | Shows | Main action |
| --- | --- | --- |
| Changes [`changes`] | "You have changes that are not online" · "The tour online is the version from {date}." | **Publish changes** |
| Still switching [`switching`] | K21 | **Check again** · Open tour. Clears itself |
| Earlier versions [`versions`], confirmation [`putback`], after [`earlier`] | The list (K20 under it); K22 as confirmation; "An earlier version is online" | **Put back** → **Put it back**; afterwards **Publish my project** |
| Updated elsewhere [`elsewhere`] | M32 to M38 of the main design, with "online" for "on GitHub" | **Publish my version…** |
| Not connected here [`newcomputer`] | K23 | **Connect to Cloudflare** |
| Token missing, revoked or expired [`signedout`] | K24 | **Connect to Cloudflare** |
| Own address [`own-address`, `own-waiting`] | K28 dialog; afterwards the own address is the link row and K25 shows until Cloudflare has set it up. Change… and Remove… beside it (K57, K58; as built: section 16) | **Use this address** |
| Details [`details`] | K6 | |
| Stop publishing [`forget`] | K30 | **Stop publishing** |
| Everything on the account | Details → **Your tours on Cloudflare…** opens 5.6 | |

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
| No room for another Worker on the account (100 free, 500 paid, shared with everything else on the account) | Preflight on first publish, by counting; or Cloudflare refusing the create | `too-many-workers` | K29 [`fail-workers`] | **Your tours on Cloudflare…** · See Cloudflare's plans ↗ · Publish somewhere else… |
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

### 5.5 The guided setup

The pattern is 2.14's: Studio states what it has measured, asks only what it cannot know, and ends on one recommendation with its reason, its monthly cost and what the author still has to do in Cloudflare. Alternatives are one click away in a small comparison. It appears after connecting, before anything is created.

**What Studio works out itself and shows as facts** (K41): the tour's size, its number of files, how many files are over 25 MB, and whether the account already has Studio tours. These answer "what are you publishing" and "how big".

**At most two questions**, each shown only when its answer changes the recommendation:

| # | Question (wording K42, K43) | Shown when | Answers, each with its consequence beside it |
| --- | --- | --- | --- |
| 1 | **Where should visitors open the tour?** | Always, once per account | **At an address Cloudflare provides** (free, works at once; the address ends in `workers.dev`) — starts selected · **At an address on a domain I already have on Cloudflare** (Studio adds the address; nothing to do at your domain's provider) · **At an address on a domain kept somewhere else** (shows K44: the tour starts on Cloudflare's address; how to get your own name on it is under Compare) |
| 2 | **This tour is larger than Cloudflare's free plan takes.** Keep it free, or use the paid plan? | Only when the tour has more than 20,000 files | **Use Cloudflare's paid plan, $5 a month** — starts selected · **Keep it free**: K45 explains that on Cloudflare this tour cannot be free; it can be published free to GitHub or a folder, or made smaller |

"Stay free" is never asked for a tour that fits the free plan: it is free, and the card says so.

**The recommendation card** (K46), one of five:

| Situation | Recommended setup | Why (shown) | A month | What only the author does in Cloudflare |
| --- | --- | --- | --- | --- |
| Up to 20,000 files, nothing over 25 MB | Free plan, Cloudflare's address | Every file is served from the Cloudflare location nearest the visitor, with no charge for visits | $0 | Nothing |
| Up to 20,000 files, some over 25 MB | Free plan, Cloudflare's address, the large files in Cloudflare's storage | Large files cannot be website files; storage is free up to 10 GB for the account | $0 up to 10 GB, then $0.015 a GB | Switch on storage once (K31's path) |
| 20,001 to 100,000 files | Workers Paid plan | The free plan takes 20,000 files a tour | $5, plus storage beyond 10 GB | Choose the paid plan (K47's path) |
| Over 100,000 files | Not on Cloudflare (K34) | Cloudflare takes 100,000 files a tour | — | — |
| Any of the above, answer "a domain on Cloudflare" to question 1 | The same, at an own address | Studio adds the address after the first publish | The same; the domain's own yearly price is separate | Nothing more, if the domain is in this account |

**Compare other ways** (K48) opens a table of at most four rows: the recommended setup, and the others that apply to this tour, each with "Where visitors open it", "Speed", "A month" and "What you do in Cloudflare". The "Speed" column says the same for every row that uses website files: "Served from the Cloudflare location nearest the visitor". The large-file row says "Read from one storage region on each visit". Under the table, **Why not put everything in Cloudflare's storage?** opens the three-line answer of section 1. Choosing a row replaces the card. The rows:

| Row | Shown when |
| --- | --- |
| Free plan, Cloudflare's address | The tour fits |
| Paid plan, $5 a month: what it buys (100,000 files a tour, 500 Workers on the account, no daily limit on large-file fetches); "Not faster" | Always |
| Your own address on a domain at Cloudflare: register one in Cloudflare (yearly price shown there) or add one you have; then Studio gives every tour an address on it | Question 1 answered "kept somewhere else" or "on Cloudflare" |
| Your own address on a domain kept somewhere else: "Studio cannot set this up yet. It needs a different Cloudflare product, or your domain's DNS moved to Cloudflare." | Question 1 answered "kept somewhere else", and only until decision 2 is taken |

**Why this pattern, for non-specialists.** People who do not know Cloudflare's products cannot weigh a plan table; they can answer a question about their own situation. One recommendation with its reason and price gives a safe default and a reason to trust it, and the comparison is there for the person who wants to check, without making everyone read it. Two questions is the fewest that cover the owner's requirements: the domain question cannot be answered by Studio (it would need a zone permission the token does not have), and the paid question has a cost the author must accept. Everything else is measured.

### 5.6 Your tours on Cloudflare (the management view)

Opened from Details (**Your tours on Cloudflare…**) and from the connected line in setup. It replaces the panel's body, with **Back** to the tour. It lists only Workers that carry Studio's marks (2.10), loaded when opened.

**Per tour** (K49): title (from the tour's version file), address with **Copy** and **Open**, "{size} at the web address, {files} files" (from the version file), "{size} in Cloudflare's storage" (from the bucket, only if there is one), "{n} earlier versions kept", "last published {date}", "about ${x} a month" (below). A tour whose project is open here is marked "This project".

**For the account** (K51): "{n} of {limit} Workers in this account are used, {m} by Studio tours" · "{size} of 10 GB free storage used" · "{k} tours need the paid plan" · "Estimated: about ${total} a month for what Studio published" and the assumptions line: "Based on what is stored and how many files each tour has. Cloudflare does not tell Studio about visits; visits to website files are free, and each fetch of a file over 25 MB counts as a request. Anything else on your account is not included." · **See what Cloudflare charges ↗** (Billing → Billable usage).

**The estimate**, per tour: $0, plus the tour's share of storage beyond the free 10 GB at $0.015 a GB-month, plus, if any tour needs the paid plan, $5 once for the account (shown on the account line, not split between tours). Request charges are shown as "plus requests for large files beyond 10 million a month" only when a tour has storage, because Studio cannot see visits.

**Actions per tour**, each with an in-panel confirmation that names what happens and what stays:

| Action | What Studio does through the API | Confirmation (wording) | What remains afterwards |
| --- | --- | --- | --- |
| **Take down…** | Switches the `workers.dev` address off and detaches the tour's own addresses | K52 | The Worker with all its versions, its storage (which still counts towards the 10 GB and is still charged beyond it), the publishing record. **Put it back online** reverses it |
| **Delete earlier versions…** | Deletes every Worker version except the live one, then deletes storage objects that only those versions used | K53 | The live version. Put back is no longer offered for the deleted ones |
| **Delete completely…** | Deletes the Worker (address, website files, every version), then every object in its bucket and the bucket. Only for a tour that carries all three marks | K54, with the tour's name typed to confirm | Nothing on Cloudflare except an own address's certificate, which Cloudflare keeps until removed by hand [S31], and the account's `workers.dev` name. The project on this computer is not touched |

**Stop paying…** (account action, K55), a guided sequence of three short screens:

1. **What costs money now.** From what Studio can see: the paid plan, if any Studio tour has more than 20,000 files or Studio tours and other Workers exceed 100; storage beyond 10 GB, with the size per tour; "Domains you registered at Cloudflare renew every year; Studio cannot see them." Studio cannot see whether the account actually is on the paid plan; the line says "needed by" rather than "you pay for".
2. **What Studio can reduce.** Ticked suggestions, each with what it saves: delete earlier versions' storage files of tour X (frees N GB); take down or delete the tours that need the paid plan (list). **Do these** runs them with one confirmation that lists everything. The screen ends with "What Studio published now fits Cloudflare's free plan" or says what still does not.
3. **What only you can do in Cloudflare** (K56): cancel the paid Workers plan (Billing → Subscriptions → Workers Paid → Cancel; it ends at the end of the period, with no refund for the rest of it [S52]); turn off automatic renewal of domains you no longer want (Domain Registration → Manage domains); storage has no monthly fee within the allowance, so there is nothing to cancel for it. **Open Cloudflare billing ↗**, then **I have done this** returns to the list. Studio does not cancel anything itself: its token has no billing permission (2.12).

What the view cannot do, and says so where it matters: show visits or the real bill; see other things on the account; see the account's plan; cancel a subscription.

### 5.7 The notice

Shown before anything is created on Cloudflare (after the token is accepted, before the guided setup) and available afterwards from Details ("About this setup"). It is acknowledged once per account connection: Studio stores the acknowledgement beside the token, with the account's ID; connecting another account, or the same one again after **Disconnect**, shows it again. It is not a new legal text: **it restates, in plain words, what the MIT licence already says, and adds nothing to it.**

Wording K50:

> **Before Studio sets anything up**
> This is your own Cloudflare account. It is up to you to check that it is set up the way you want, what it makes public and what it costs. Studio is provided as is, without warranty, under the MIT License. *Read the licence*
> **I understand** · Cancel

*Read the licence* opens the `LICENSE` file shipped with the application (it is in `package.json`'s `build.files`), in the system's text viewer. Studio's Help (About & licenses) already states the MIT licence; nothing there changes.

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
| K3b | What goes where, some files over 25 MB | {n} files in this tour are larger than 25 MB ({size} in all), too large for the web address itself. Studio puts them in Cloudflare's storage and serves them from the same link. Cloudflare may charge for storage beyond its free allowance. / 1 file in this tour is larger than 25 MB ({size}), too large for the web address itself. Studio puts it in Cloudflare's storage and serves it from the same link. Cloudflare may charge for storage beyond its free allowance. |
| K4 | Steps | Checking the tour · Building the website · Sending large files to Cloudflare's storage · {sent} of {total} · Sending to Cloudflare · {sent} of {total} · Putting it online · Checking the live tour |
| K5 | Finished | Online and up to date — Published {when}. Cloudflare is showing the same tour you have here. — {address} · Copy link · Open tour |
| K6 | Details rows | Published with: Cloudflare · {name} ↗ — Cloudflare account: {account} · Disconnect — Address: {address} · Use your own address… / {own address} · Change… · Remove… — Size: {size} at the web address, {count} of {limit} files / and {size} in Cloudflare's storage, for this version and the {n} before it — Scene files (D2) — About this setup (K50) — Your tours on Cloudflare… · Publish somewhere else… · Stop publishing to Cloudflare… |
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
| K19 | Under the active step | Cloudflare asked Studio to slow down. Continuing in {n} seconds. / Cloudflare asked Studio to slow down. Continuing in 1 second. |
| K20 | Under the version list | Putting a version back does not change your project. Studio keeps the newest 10 versions. |
| K21 | Still switching | Online. Cloudflare is still switching to the new version — This normally takes less than a minute. Studio keeps checking. |
| K22 | Put back, confirmation | Put the version from {date} back? — The tour online will be the tour as it was on {date}. Nothing is uploaded. Your project is not changed, and today's version stays in this list. — Put it back · Cancel |
| K23 | Another computer | Online, but not connected on this computer — This tour was published from another computer. To publish from here, connect Studio to the same Cloudflare account. Nothing is downloaded. — Connect to Cloudflare · Publish somewhere else… |
| K24 | Token missing or no longer valid | Connect to Cloudflare to publish — Last published from here on {date}. Studio can't check Cloudflare until you connect. — Connect to Cloudflare |
| K25 | Own address pending | Online. Your own address is not ready yet — Cloudflare is setting up {hostname}, which can take a few minutes. The tour already works at {address}. — Check again |
| K26 | Own address, domain not on Cloudflare | {domain} is not in this Cloudflare account. An address of your own has to belong to a domain that Cloudflare manages. Add the domain in Cloudflare ↗, or leave this empty and keep the link you have. |
| K27 | Own address in use | {hostname} is already used for something else in Cloudflare. Choose a different address, or remove the other use in Cloudflare first. |
| K28 | Own address dialog | Use your own address — For example tour.example.com. The domain has to be managed by Cloudflare in this account. — Address — Use this address · Cancel |
| K29 | Too many Workers on the account | This Cloudflare account has no room for another tour — It already has {count} Workers, and Cloudflare's {plan} plan allows {limit}. Studio tours use {mine} of them. Nothing was sent. — Your tours on Cloudflare… · See Cloudflare's plans ↗ · Publish somewhere else… |
| K30 | Stop publishing | Stop publishing to Cloudflare from this project? — The tour stays online. Studio just forgets the link. You can connect again later. — Stop publishing · Cancel — To take it off the internet, use Your tours on Cloudflare… |
| K31 | `storage-off` | Cloudflare's storage is not switched on for this account — {n} files in this tour are larger than 25 MB and have to go into Cloudflare's storage (R2). It has a free allowance, but Cloudflare asks you to switch it on once. Nothing was sent. / 1 file in this tour is larger than 25 MB and has to go into Cloudflare's storage (R2). It has a free allowance, but Cloudflare asks you to switch it on once. Nothing was sent. — Switch on storage in Cloudflare ↗ · Check again — In Cloudflare: Storage & databases → R2 → Overview, then follow the steps there. |
| K32 | `no-permission` | This Cloudflare token can't change the tour — It is not allowed to {publish websites / use storage}. Create a new token; the Cloudflare page has the right permissions chosen. — Connect again · Publish somewhere else… |
| K33 | `too-many-files`, free plan | This tour has too many files for Cloudflare's free plan — It has {count} files. Cloudflare's free plan takes 20,000; its paid plan ($5 a month) takes 100,000. Nothing was sent. — See Cloudflare's plans ↗ · Check again · Publish somewhere else… |
| K34 | `too-many-files`, any plan | This tour has too many files for Cloudflare — It has {count} files; Cloudflare takes 100,000. Nothing was sent. — Publish somewhere else… |
| K35 | `rate-limited` | Cloudflare asked Studio to wait — Cloudflare limits how fast files can be sent. {sent} of {total} were sent. The tour online has not changed. Studio continues by itself at {time}. / Cloudflare limits how fast files can be sent. {sent} of {total} was sent. The tour online has not changed. Studio continues by itself at {time}. — Continue now · Not now |
| K36 | `place-gone` | Studio can't find the tour on Cloudflare any more — {name} was deleted in Cloudflare, or this token can no longer see it. — Publish it again as new · Publish somewhere else… |
| K37 | `not-showing` | Sent, but the live tour is not showing it — Cloudflare accepted the new version, but {address} still shows the one from {date}. — Check again · Open tour |
| K38 | Disconnect | Disconnect from Cloudflare on this computer? — Studio forgets the token. Published tours stay online. To stop the token working anywhere, also delete it in Cloudflare ↗. — Disconnect · Cancel |
| K39 | Connect existing | Connect to a tour that is already on Cloudflare — Use this when the tour was published before, from another computer or another copy of the project. — The tour's link · Find it |
| K40 | Technical details | Worker: {name} — Account ID — Version ID — Storage bucket — Open in Cloudflare ↗ |

### 6.3 Guided setup, management view, notice

| ID | Where | Text |
| --- | --- | --- |
| K41 | Setup, facts | This tour: {size}, {files} files. / None is larger than 25 MB. / {n} files are larger than 25 MB ({size} in all). / 1 file is larger than 25 MB ({size}). |
| K42 | Question 1 | Where should visitors open the tour? — At an address Cloudflare provides · Free, and it works at once. It looks like {example}. / At an address on a domain I already have on Cloudflare · Studio adds the address for you. / At an address on a domain kept somewhere else · |
| K43 | Question 2 | This tour has more files than Cloudflare's free plan takes — It has {files} files; the free plan takes 20,000 for each tour. — Use Cloudflare's paid plan · $5 a month for the whole account. Up to 100,000 files a tour. / Keep it free |
| K44 | Domain elsewhere | Your tour starts at an address Cloudflare provides. Cloudflare can only put a tour on your own domain when that domain is managed by Cloudflare. Compare other ways shows what that takes. |
| K45 | Keep it free, too large | On Cloudflare this tour cannot be free. You can publish it free to GitHub or to a folder, or remove scenes to bring it under 20,000 files. |
| K46 | Recommendation card | Recommended: {setup} — {why} — About ${cost} a month. / What you do in Cloudflare: {nothing / switch on storage once / choose the paid plan}. — Use this setup · Compare other ways |
| K47 | Paid plan path | In Cloudflare: Workers & Pages → Plans, then choose the paid plan and add a payment method. Then come back here and press Check again. |
| K48 | Comparison | Compare other ways — Where visitors open it · Speed · A month · What you do in Cloudflare — Served from the Cloudflare location nearest the visitor. / Read from one storage region on each visit. / Not faster; more room. — Why not put everything in Cloudflare's storage? — Choose |
| K49 | Management, per tour | {title} · This project — {address} · Copy · Open — {size} at the web address, {files} files · {size} in Cloudflare's storage — {n} earlier versions kept / 1 earlier version kept / No earlier versions kept · last published {date} — About ${cost} a month — Take down… · Delete earlier versions… · Delete completely… / Taken down · Put it back online |
| K50 | The notice | Before Studio sets anything up — This is your own Cloudflare account. It is up to you to check that it is set up the way you want, what it makes public and what it costs. Studio is provided as is, without warranty, under the MIT License. — Read the licence — I understand · Cancel |
| K51 | Management, account | Your tours on Cloudflare — Account {account} — {n} of {limit} Workers used, {m} by tours from Studio · {size} of 10 GB free storage used · {k} tours need the paid plan / 1 tour needs the paid plan / No tour needs the paid plan — Estimated: about ${total} a month for what Studio published. — Based on what is stored and how many files each tour has. Cloudflare does not tell Studio about visits: visits to website files are free, and each fetch of a file over 25 MB counts as a request. Anything else on your account is not included. — See what Cloudflare charges ↗ · Stop paying… · Back |
| K52 | Take down | Take "{title}" off the internet? — {address} stops working. The tour, its earlier versions and its files in storage stay on Cloudflare, so you can put it back online. Storage beyond the free 10 GB is still charged. — Take it down · Cancel |
| K53 | Delete earlier versions | Delete the {n} earlier versions of "{title}"? / Delete the earlier version of "{title}"? — The tour online stays as it is. You will no longer be able to put those versions back. {size} of files in storage that only they used are deleted. This can't be undone. / The tour online stays as it is. You will no longer be able to put that version back. {size} of files in storage that only it used are deleted. This can't be undone. — Delete earlier versions · Cancel |
| K54 | Delete completely | Delete "{title}" from Cloudflare? — This deletes: the tour at {address}, its {n} earlier versions, and {size} of files in Cloudflare's storage. It can't be undone. Your project on this computer is not changed; publishing again makes a new copy. / This deletes: the tour at {address}, its earlier version, and {size} of files in Cloudflare's storage. It can't be undone. Your project on this computer is not changed; publishing again makes a new copy. — Type {name} to confirm — Delete completely · Cancel |
| K55 | Stop paying, steps | What costs money now — {lines} / What Studio can reduce — {ticked suggestions, each with what it saves} — Do these · Not now / What Studio published now fits Cloudflare's free plan. / Still over the free plan: {what} |
| K56 | Stop paying, in Cloudflare | What only you can do in Cloudflare — Cancel the paid Workers plan: Billing → Subscriptions → Workers Paid → Cancel. It ends at the end of the billing period; the rest of the period is not refunded. — Domains you registered at Cloudflare renew every year: Domain Registration → Manage domains. — Storage has no monthly fee within the free allowance; there is nothing to cancel for it. — Open Cloudflare billing ↗ · I have done this |

### 6.4 Own address (plan CF12, added for issue #51)

K25 to K28 above are the dialog and its refusals. These are the rest.

| ID | Where | Text |
| --- | --- | --- |
| K57 | Remove own address | Remove {hostname} from this tour? — Links to {hostname} stop working. The tour's link is {address} again. — Cloudflare keeps the certificate it made for {hostname} until you delete it: SSL/TLS → Edge Certificates. — Remove · Cancel |
| K58 | Changed, the old address not removed | {hostname} is now the tour's address. Studio could not remove {old hostname}, so it still leads to the tour too. You can remove it under Details. |
| K59 | Waiting, own address | Adding {hostname} in Cloudflare… / Removing {hostname} in Cloudflare… / Checking {hostname}… |
| K60 | Delete completely, own address | {hostname} is removed from the tour too. Cloudflare keeps the certificate it made for it until you delete it: SSL/TLS → Edge Certificates. |
| K61 | Put back online, own address not attached | The tour is online again at {address}. Studio could not attach {hostname} again; you can add it under Details. |
| K62 | Own address, not an address | Type an address like tour.example.com. |

### 6.5 A new name (issue #51, "Change the name…")

The name field reuses K2 and K15 as in first setup. Progress is the publish's own (K4).

| ID | Where | Text |
| --- | --- | --- |
| K63 | Details, beside the Cloudflare address | Change the name… |
| K64 | New name dialog | Change the name in the web address — Cloudflare cannot rename a site. Studio publishes this tour again under the new name, as a new site. — The old link, {old address}, stops working when the old site is removed. So does every link, QR code and bookmark to it. — {own address} moves to the new site and keeps working. / {own addresses} move to the new site and keep working. / Only an address on your own domain keeps working when the name changes. — Studio sends {size} of large files again, to new storage for the new name. — Publish under the new name · Cancel |
| K65 | After a new name, the old site | The old site is still online — {old address} still shows the tour. — Remove: the old site is deleted completely, with its earlier versions. Its link stops working. / Keep both: the old link keeps working. It counts as a second site; you can remove it later from Your tours on Cloudflare. — Remove the old site · Keep both for now |
| K66 | Waiting, old site | Removing the old site in Cloudflare… / Moving your own addresses to the new site… / Keeping both… |
| K67 | Own address left on the old site | {hostname} is still on the old site at {old address}. Studio could not move it to the new site. — Move it now |
| K68 | Old site, outcome | The old site was removed. / Studio did not remove {old address}: it no longer carries this tour's marks. Remove it in Cloudflare if you no longer need it. / Studio could not remove the old site. It is still online at {old address}. — Try again |
| K69 | A new name noted, not finished | The name change is not finished — Studio has not finished publishing the tour at {new address}. It is still online at {old address}. — Publish under the new name · Check again · Remove the unfinished site |
| K70 | New name dialog, an earlier old site undecided | {old address} stays online and is listed under Your tours on Cloudflare, where you can remove it. |
| K71 | Own address, Cloudflare refused the token (403) | This token is not allowed to add or remove this address. Cloudflare's own answer is under Technical details. If you change the token in Cloudflare or create a new one, connect again. |

---

## 7. What is stored where

| Where | What | Notes |
| --- | --- | --- |
| Project, private: `.spark-tour-publish.json`, `places.cloudflare` | `siteId`, `accountId`, `accountName` (as last seen), `name`, `address`, `ownAddress` (as last seen), `previous` (after Change the name…: the old site's name, address, publishing ID and own addresses still on it, 16.6), `usesStorage`, `last` {`revision`, `versionId`, `publishedAt`, `fingerprint`, `status`, `bytes`, `files`} | Travels with the project; never exported, served or uploaded, as today. No secret. An account ID is an identifier, not a credential |
| This computer: `<userData>/cloudflare-credentials.bin` | The token, encrypted with `safeStorage`; beside it in clear, the account's name and ID, the token's kind (user or account) and ID, and when the notice (K50) was acknowledged for this account | One Cloudflare connection per Windows user, used by all projects |
| This computer: `<userData>/cloudflare-taken-down.json` | For each tour taken down from this computer: the own addresses Studio detached, by account ID, Worker name and siteId (CF12) | So that **Put it back online** attaches them again. No secret. Lost, put back online attaches nothing and the author adds the address again under Details |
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
| **Take down…** (5.6) | Switches the address off | Everything on Cloudflare, ready to put back online; storage still counts |
| **Delete completely…** (5.6) | Deletes the Worker (address, website files, all versions), then empties and deletes the bucket | An own address's certificate, which Cloudflare does not delete with it [S31]; the token; the account's address name |
| **Disconnect** | Studio forgets the token | Everything online |

**What Studio refuses.**

- To publish over a Worker that does not carry this tour's tag. A name that holds something else is refused by name; a name that holds another Studio tour needs the named confirmation of the main design.
- To delete a Worker or a bucket that does not carry Studio's tag and this tour's publishing ID, and to delete any object outside `big/` and `studio/`.
- To enable the `r2.dev` address, to change any setting of a zone, to touch DNS records other than through attaching an own address the author typed.
- To attach a hostname that Cloudflare lists for any other Worker (Attach is a `PUT`, and what it does to a hostname attached elsewhere is not documented: Studio looks first and refuses with K27 without writing), and to detach a domain that Cloudflare does not list for this tour's Worker. The Worker's two tags are proved again immediately before every attach and detach (CF12, `desktop/cloudflare/own-address.cjs`).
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

Content types are sent with each file at upload, from the table the local server already uses (`desktop/server.cjs`): `.js` and `.mjs` as `text/javascript`, `.json` as `application/json`, `.webp` as `image/webp`, `.wasm` as `application/wasm`, `.sog` and `.bin` as `application/octet-stream`, audio and video by their types. (The first draft listed `.json` and `.webp` as `application/octet-stream`; that was a slip, and would have cost `.json` its compression.) Compression then follows from the type [S39]: `application/json`, `text/javascript`, `text/html`, `text/css`, `image/svg+xml` and `application/wasm` are compressed; `image/webp` and `application/octet-stream` are not.

`/_s/` needs the published paths of scene files to differ from the project's: the folder of a scene is published as `_s/<fingerprint>/…`, and the published `sceneUrls` and `collider` entries point there. It is a transformation of the published copy only, uses fields the viewer reads today, and is its own task so that the destination can ship before it. Until then scene files revalidate, as on the present host.

No zone setting is changed by Studio. On an own address the zone's HTTP/3 switch is the owner's [S40].

---

## 10. Costs

Prices as published on 3 December 2026 [S18] [S19] [S35]:

- Requests for website files: free and not limited; storing them costs nothing.
- Worker requests (here: only fetches of files over 25 MiB): free plan 100,000 a day; paid plan $5 a month including 10 million a month, then $0.30 a million.
- R2: 10 GB stored, 1 million writes and 10 million reads a month free; then $0.015 a GB-month, $4.50 a million writes, $0.36 a million reads. Sending data to visitors is not charged. Deleting is free.
- More than 20,000 files needs the paid plan.

**Free and paid side by side, per month** (the recommended design; the setup Studio would recommend is in bold):

| Tour | Plan | 100 visits | 10,000 visits | 1,000,000 visits | Cloudflare products it uses |
| --- | --- | --- | --- | --- | --- |
| A: 0.5 GB, 2,000 files, none over 25 MiB | **Free** | **$0** | **$0** | **$0** | Workers Free (static assets) |
| | Paid | $5 | $5 | $5 | Workers Paid. Buys nothing this tour needs |
| B: 3 GB, 9,000 files, none over 25 MiB | **Free** | **$0** | **$0** | **$0** | Workers Free (static assets) |
| | Paid | $5 | $5 | $5 | Workers Paid. Buys nothing this tour needs |
| C: 20 GB, 60,000 files, two 1.5 GB `.sog` archives | Free | Not possible: 60,000 files is over the 20,000 a tour of the free plan | — | — | — |
| | **Paid** | **$5** | **$5** | **$5** | Workers Paid (for the file count); R2 for the two archives (3 GB, inside the free 10 GB); 100 / 10,000 / 1,000,000 archive fetches are as many Worker requests and storage reads, inside the 10 million of each included |

Assumptions: a visit loads the viewer and the tour's data (about 50 files) and two scenes (about 400 files); in tour C a visit also opens one of the two archives. Website-file requests are free and unlimited [S35] [S19]; the free plan's daily limit of 100,000 Worker requests applies only to the Worker's own code, which in the recommended design runs only for files in storage (an inference: no page says in one sentence that website-file requests do not count towards it). Publishing writes (about 50 storage writes for each new 1.5 GB archive) are far inside the free million. Nothing is charged for data sent to visitors [S18] [S19]; at the right-hand column tour C sends about 1.5 PB a month, and nothing read sets a cap on volume, but that silence should not be taken as a promise (12.2). A domain of one's own adds its yearly price, shown in Cloudflare's checkout (not read).

**What paying buys, exactly**:

| Need | Product and plan | Cost | Buys |
| --- | --- | --- | --- |
| A tour over 20,000 files | Workers Paid | $5 a month for the account | Up to 100,000 files a tour |
| More than 100 Workers on the account (Studio tours and anything else) | Workers Paid | The same $5 | Up to 500 |
| More than about 100,000 fetches a day of files over 25 MiB, across the account | Workers Paid | The same $5, then $0.30 a million beyond 10 million a month | No daily limit |
| More than 10 GB of files over 25 MiB in total | R2 Standard | $0.015 a GB-month beyond 10 GB | Room |
| An own name | A domain on Cloudflare | Its yearly price | The address, and the zone's settings |
| Speed | — | — | Nothing on sale changes how a website file reaches a visitor below Enterprise (2.9) |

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

The headline: **tours A and B cost nothing at any of the three visit counts on the free plan; tour C needs the $5 paid plan and costs $5 a month at all three, because the only per-visit charges (archive fetches and reads) stay inside what the plan includes.** Tour C cannot be free on Cloudflare in this design; the only free shape (scene files in storage through the Worker, 4.3) would stop serving scenes at about 250 visits a day (400 scene requests each against 100,000 a day).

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
| 6.5 | New codes: `storage-off`, `too-many-files`, `too-many-workers`, `rate-limited`, `not-showing`. `{place unchanged}` for Cloudflare is already defined |
| 6.7 | K1 to K6 replaced by K1 to K56 of 6.2 and 6.3 here |
| 7.1 | `places.cloudflare` fields as in section 7 here; two new rows for this computer; `publish-folders.json` is not used by Cloudflare |
| 8.1, 8.2 | The "Cloudflare is specified, not built" row and the "Cloudflare. Nothing was tried." item point here |

**`specs/publishing/plan.md`**

| Place | Change |
| --- | --- |
| Diagram under "Order and risk" | The Cloudflare line becomes the diagram of `cloudflare/plan.md`; it needs A, B, C, D's orchestrator and site listing, G; it does not need F's Git part |
| Task A | The contract gains `connectService`, `disconnectService`, `setOwnAddress`, `removePublished`; `checkPublishSetup` for Cloudflare; `listCloudflareTours`, `acknowledgeNotice`; `confirm` gains `take-down`, `delete-versions`, `delete-tour`, `notice`; the stand-in gains Cloudflare's states. Wording keys K1 to K56 |
| Task B | `places.cloudflare` as in section 7 |
| Task C | `readSiteVersion` accepts the recorded `workers.dev` address and listed own addresses |
| Task D | The orchestrator must offer the built site as a **listing** (published path, source file, size, time) without copying scene files, and must not assume a website folder or Git for every destination |
| "Later, under issue #2: Cloudflare" | Replaced by `cloudflare/plan.md` (tasks CF1 to CF14) |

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
- The three permissions suffice for everything, own addresses included. The API schema lists Workers Scripts Write among the permissions accepted by Create a Workers Subdomain, Update Worker Script Subdomain, Attach Worker Domain, the version calls and Delete Worker Version [S59]. Cloudflare's Workers authorization page (25 November 2026) asks for Workers Routes Write on the zone as well [S65], but on the owner's account (5 December 2026) an attach with a token made by Studio 1.27.0 succeeded. Detach with such a token was not reported.
- Files uploaded but not yet deployed cannot be fetched by anyone.
- A Worker's `tags` and a version's message can be written through the upload call and read back.
- The redaction pattern for tokens: only the `cfut_` prefix is documented.

**Not read at all:** Cloudflare's terms of service on what may be served; the `aws4fetch` page (seen in search results only); the OAuth integration page, which would say whether a local redirect is allowed.

**Windows**: `safeStorage` behaviour for a portable build, long paths, and antivirus locks while hashing were not exercised.

**Not settled by any page, and not measurable in one sitting:** whether website-file requests count towards the free plan's 100,000 Worker requests a day; whether Cloudflare accepts a petabyte a month of free egress without comment; what happens to a Worker with more than 20,000 files when the paid plan is cancelled.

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
- **Deleting a tour completely does not remove everything**: the token, the account's address name and an own address's certificate remain.
- **Cloudflare keeps every published byte** for up to 100 versions as website files, at no charge today. A change in that policy would land here.

### 12.3 What the second review corrected

| Where | The first draft said | Corrected to | Source |
| --- | --- | --- | --- |
| 1, 2.9 | Where a website file's first request is filled from is not documented | Documented: from Cloudflare's asset store, then kept at that location; tiered caching serves other locations from a nearby copy | [S58] |
| 2.5, 2.9, 2.11 | No edge cache is documented for a Worker on `workers.dev` | Workers Cache (November 2026) caches a Worker's answers in a tiered cache, also on `workers.dev`, but makes every request to that Worker billed, website files included, and caches at most 512 MB for every account at launch. Not used, for those reasons | [S41] [S62] |
| 2.1, 2.10, 2.12, 3.6 | Versions could not be removed | The API has Delete Worker Version; the management view uses it | [S59] |
| 2.10 | Studio finds its tours by listing every Worker | List Worker Scripts takes a `tags` filter | [S59] |
| 2.12, 5.6 | The API cannot cancel subscriptions | It can (Delete Subscription, Billing Write); Studio does not ask for billing permissions and sends the author to the dashboard | [S59] [S52] |
| 2.12 | Storage use only by listing | Also an account-level metrics call, which may lag | [S59] |
| 2.1 | Pages: 100,000 files "paid with a setting" | On "paid plans (Pro, Business, Enterprise)" with `PAGES_WRANGLER_MAJOR_VERSION=4`; whether Workers Paid counts is not said. A CNAME record without first adding the domain gives error 522 | [S5] [S46] |
| 2.2, 3.3 | The guide's faults: hash length and file shape | Also: no hash function named in prose, no field names, a malformed JSON sample, and two different final routes (single `PUT`, or version then deployment). Studio uses the two-call route after the first publish | [S1] |
| 2.4 | User token template link | Account token template link preferred: it asks which account and shows permissions it could not apply | [S15] [S23] |
| 2.4 | OAuth: "anyone can register" | Registering needs an Administrator role on the registering account; making a client public is permanent and needs a verified domain; device-code sign-in is not supported | [S12] |
| 2.5 | Three ways to an address | Seven, with Cloudflare for SaaS, a partial zone and `r2.dev`/signed links ranked and rejected | [S42] [S60] [S61] |
| 2.13 | Access: free allowance not read | Zero Trust Free covers 50 users | [S63] |
| 2.13 | Location of storage, briefly | Location hints, honoured only at first creation; jurisdictions fixed for ever | [S64] |
| 5, 6 | "Take the tour offline" deleted everything; no management view, no guided setup, no notice | Take down (reversible) and Delete completely in a management view (5.6); guided setup (5.5); the notice (5.7) | Owner's requirements |
| 10 | One cost table | Free and paid side by side for the three example tours, and what paying buys | [S18] [S19] |
| 9.2 | `.json` and `.webp` sent as `application/octet-stream` | Their own types, as `desktop/server.cjs` has them | [S39] |
| Header | A trial script in `trial/` | The script is printed in `trial.md`; no code file is part of this design | — |

Facts the architecture rests on, re-read and unchanged: 25 MiB a website file and 20,000 / 100,000 files a version; 100 / 500 Workers an account; 100,000 Worker requests a day free; website-file requests free and unlimited; Workers custom domains need an active zone; R2 custom domains need a zone in the same account, and a domain elsewhere needs a partial setup, which is Business or Enterprise only; Pages custom domains accept a subdomain by CNAME; `workers.dev` is meant for non-critical sites, its Browser Integrity Check cannot be switched off; R2 prices; 512 MB largest cached file below Enterprise; `.json` not cached by default, `.webp`, `.bin`, `.mp3` cached; `image/webp` and `application/octet-stream` not compressed; Zstandard on Free, Brotli on Pro and Business; S3 keys from the token's ID and the SHA-256 of its value; the template link's keys; range requests to website files answered with the whole file and status 200.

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
| S31 | [Workers custom domains](https://developers.cloudflare.com/workers/configuration/routing/custom-domains/) | 12 Nov 2026, re-read 5 Dec 2026 |
| S32 | [API: attach Worker domain](https://developers.cloudflare.com/api/resources/workers/subresources/domains/methods/update/) | undated, re-read 5 Dec 2026 |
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

| S46 | [Pages custom domains](https://developers.cloudflare.com/pages/configuration/custom-domains/) | 28 Nov 2026 |
| S47 | [Registrar: register a domain](https://developers.cloudflare.com/registrar/get-started/register-domain/) | 24 Apr 2026 |
| S48 | [Smart Tiered Cache](https://developers.cloudflare.com/cache/how-to/tiered-cache/) (cited by the first draft; not re-read) | — |
| S49 | [Cache Reserve](https://developers.cloudflare.com/cache/advanced-configuration/cache-reserve/) (cited by the first draft; not re-read) | — |
| S50 | [Spend management](https://developers.cloudflare.com/billing/manage/spend-management/) (13 Nov 2026); [billable usage](https://developers.cloudflare.com/billing/manage/billable-usage/) and [budget alerts](https://developers.cloudflare.com/billing/manage/budget-alerts/) (seen in search results, not read) | as given |
| S51 | Billing API: see S59 (Subscriptions) and S65 | — |
| S52 | [Cancel a subscription](https://developers.cloudflare.com/billing/cancel-subscription/) | 29 May 2026 |
| S53 | [Workers: Cloudflare Access](https://developers.cloudflare.com/workers/configuration/cloudflare-access/) (cited by the first draft; not re-read) | — |
| S54 | [Web Analytics: get started](https://developers.cloudflare.com/web-analytics/get-started/) | 17 Apr 2026 |
| S55 | [Nielsen Norman Group: progressive disclosure](https://www.nngroup.com/articles/progressive-disclosure/) | undated |
| S56 | [GOV.UK design notes: one thing per page](https://designnotes.blog.gov.uk/2015/07/03/one-thing-per-page/) | 3 Jul 2015 |
| S57 | [Nielsen Norman Group: ten usability heuristics](https://www.nngroup.com/articles/ten-usability-heuristics/) | undated |
| S58 | [Workers static assets overview](https://developers.cloudflare.com/workers/static-assets/) | 30 Nov 2026 |
| S59 | Cloudflare API schema, [`cloudflare/api-schemas` `openapi.json`](https://github.com/cloudflare/api-schemas), branch `main`: List Worker Scripts (`tags`), Delete Worker Version, Workers Subdomain, Worker Domains, Deployments, Account-Level Metrics (R2), Subscriptions, Registrar, Web Analytics (`rum/site_info`), Access apps; with each endpoint's accepted token permissions | read 3 Dec 2026 |
| S60 | [Cloudflare for SaaS plans](https://developers.cloudflare.com/cloudflare-for-platforms/cloudflare-for-saas/plans/) | 14 Aug 2026 |
| S61 | [Cloudflare for SaaS: Workers as your fallback origin](https://developers.cloudflare.com/cloudflare-for-platforms/cloudflare-for-saas/start/advanced-settings/worker-as-origin/) | 8 Nov 2026 |
| S62 | [Workers Cache limitations](https://developers.cloudflare.com/workers/cache/limitations/) | 18 Nov 2026 |
| S63 | [Zero Trust plans](https://www.cloudflare.com/plans/sase-zero-trust.md) | undated |
| S64 | [R2 data location](https://developers.cloudflare.com/r2/reference/data-location/) | 19 Aug 2026 |
| S65 | [Workers authorization: Workers](https://developers.cloudflare.com/workers/authorization/workers/) | updated 25 Nov 2026, read 5 Dec 2026 |
| S66 | [Blog: Give every teammate and agent the right level of access to your Workers](https://blog.cloudflare.com/workers-granular-authorization/) | 15 Sep 2026, read 5 Dec 2026 |
| S67 | [API: List Worker Domains](https://developers.cloudflare.com/api/resources/workers/subresources/domains/methods/list/) | undated, read 5 Dec 2026 |
| S68 | [API: Detach Worker Domain](https://developers.cloudflare.com/api/resources/workers/subresources/domains/methods/delete/) | undated, read 5 Dec 2026 |
| S65 | [Blog: the Billable Usage API](https://blog.cloudflare.com/billable-usage-api/) | 3 Aug 2026 |

Re-read on 3 December 2026 by the second review, with the dates above where they differ from the first: S1, S2, S5, S12, S15, S18, S19, S20, S23, S25, S31, S33, S34, S35, S38, S39, S41, S42, S46, S47, S52, S54. Where two pages disagree, the text says so where it uses them: the Pages files limit (S5, S6), Edit and Write in permission names (S13), module required or not and the hash function (S1, S9, Wrangler source).

---

## 14. Decisions for the owner

| # | Decision | Recommendation | The alternative |
| --- | --- | --- | --- |
| 1 | What the tour is on Cloudflare | **One Worker with website files; storage only for files over 25 MB.** Free for the present kind of tour, one address, no CORS | Scene files always in storage (the split of issue #2's research). More moving parts, and either a per-request charge or a domain on Cloudflare (4.3). Taken only if the trial says website files cannot carry the tour |
| 2 | Workers or Pages | **Workers.** Where Cloudflare is going; documented upload; one address for large files | Pages, which alone allows an own address on a domain whose DNS stays elsewhere (one CNAME per tour). Worth it only if that address matters; trial step 12 lets the owner see it working before deciding. If chosen, it is one more host behind CF5's seam (plan task CF12b) |
| 3 | How Studio connects to the account | **A token, created from a pre-filled Cloudflare page and pasted once.** Can be built and relied on now | OAuth sign-in in the browser, no paste. Possible since June 2026, but someone must register and maintain a public client, and large files have no upload path with it yet. A good second step |
| 4 | Old large files in storage | **Studio removes those that none of the newest ten versions uses, after seven days.** Storage does not grow without bound | Never delete; show the size and a **Remove unused files…** button. Safer, one more control, and storage grows with every re-import of a large scene |
| 5 | Removing a tour from the internet | **The management view offers Take down (reversible) and Delete completely (name typed to confirm)**, as the owner's requirement 6 asks. A public site needs a quick way down, and a forgotten one should not keep costing | As with GitHub: Studio deletes nothing and links to Cloudflare. Consistent, but two dashboards and several clicks at the moment someone wants it gone |
| 6 | The first build's limit | **Up to 100,000 files; beyond that "too many files for Cloudflare".** Covers a tour of about eighty streamed scenes | Build scene-files-in-storage as well, for tours beyond that. Not needed by any tour described so far |
| 7 | The address | **Start with the Cloudflare link; add an own address when the domain is on Cloudflare.** Nothing to decide before the trial's first step shows where the domain's DNS is | Move the domain's DNS to Cloudflare first, so the tour is at an own address from the start |
| 8 | Cloudflare's own cost figures in the management view | **Not in the first build.** Studio's estimate, with its assumptions, and a link to Cloudflare's billing page. The token stays without billing permissions | An optional **Show Cloudflare's figures** that asks for a second token with Billing Read and shows the account's month-to-date total per product [S65]. Exact, but account-wide and one more secret |

## 15. Owner review (3 December 2026)

The owner approved the design and the recommendations in section 14, and
approved building it on an experimental branch (`experimental/cloudflare`)
before the hands-on trial. Where this section differs from the text above,
this section wins.

1. **Token expiry.** If the pre-filled token link can set an expiry, it sets
   the end of the same day, and Studio forgets its stored copy then. If the
   link cannot set an expiry, the token has none ("never is fine: this is a
   static site"). Either way the panel has **Disconnect**, which forgets the
   token at once. Whether the link can set the expiry is a question for the
   trial (add it to step 9's notes).
2. **Say what the token can reach.** The connect screen states plainly that
   the token can change every Workers site and every R2 bucket in the
   account, not only what Studio creates. (To verify against Cloudflare's
   documentation when CF2 is built: the R2 permission is account-wide by
   default, and whether a token that must create one bucket per tour can be
   narrowed to named buckets. Record the answer here.)
3. **A separate account for tours.** When the guided setup learns that the
   account already hosts other sites or data, it recommends a separate, free
   Cloudflare account for tours, with the reason: complete isolation from
   the user's other sites and stored files, and no extra work in Studio.
   This is a recommendation with a "Use this account anyway" path, not a
   block.
4. **The notice** keeps the wording of K50.
5. **A project moved to another computer, and an expired token,** behave as
   sections 3.7 and 5 describe: the project carries no token; "Connect to
   Cloudflare" restores publishing, and the tour, its address and its
   versions are untouched.

The trial (CF1) still waits for the owner to be present. Everything else is
built against the stand-in for Cloudflare's APIs, and nothing in the build
touches a real account until the trial and the release gate.

### Added after the trial (3 December 2026)

6. **Links into Cloudflare's dashboard.** Wherever the panel sends the user
   to Cloudflare (create a token, switch on R2, plans, billing and
   subscriptions, API tokens, a tour's Worker, its settings), it gives a
   direct link to that exact page, because the dashboard is hard to
   navigate. Use the generic form that works signed in or not and needs no
   account ID, `https://dash.cloudflare.com/?to=/:account/<page>` (the
   token link of the trial is of this form and worked: it asks for sign-in
   if needed and lands on the page). Where a page has no working generic
   form, build the link from the account ID once Studio knows it. Every
   link is listed in one table in the wording file with the page it must
   land on, and the release gate (CF14) opens each one signed in and signed
   out.
7. **The Workers permission.** Cloudflare's token page marks "Workers
   Scripts" as Legacy. The current permission is "Workers", with the roles
   Metadata Read-only, Content Read-only, Editor and Admin. Studio must not
   build on the legacy one: the token link asks for Workers with the least
   role that can upload a site (expected: Editor; to be proved by an upload
   before CF2 fixes the list), Workers R2 Storage: Edit and Account
   Settings: Read.
8. **Trial results** are in `trial-results.md`. In short: the real tour
   (7,811 files, 3.29 GB) is accepted whole as website files on the free
   plan; a site needs no code; Cloudflare does not check file hashes; a
   one-byte republish sends one file in 17 seconds; put back takes effect
   within seconds; the token is an account token starting `cfat_`; the link
   cannot preset an expiry, so tokens have none by default; website files
   ignore range requests, so the large-file route must answer them itself;
   browsers are told to revalidate every file, so Studio adds a headers
   file to let them keep scene files.
9. **Token expiry: 7 days (owner's decision, replacing item 1 of section 15
   and the "none by default" line of item 8).** The token is meant to expire
   after 7 days. Cloudflare documents only the permissions and the name as
   parameters of the token link, and the trial's link opened on "No
   expiration", with 7 days as a one-click preset. So: first try whether an
   undocumented parameter on the link pre-selects an expiry (it only opens a
   form; nothing is created) and record the result. If one works, the link
   pre-selects 7 days. If none does, the connect screen says in one line to
   choose "7 days" under Token expiration before creating the token. Either
   way Studio treats an expired token as "sign-in needed" and asks to
   connect again; the tour, its address and its versions are untouched.
   Disconnect still forgets the token at once.

---

## 16. Own address, as built (issue #51)

Built 5 December 2026 for the owner's request: "add a way to change a cloudflare web address, especially from the default free one to a cloudflare managed domain." This is plan task CF12. Everything below was built and tested against the stand-in for Cloudflare (`tests/stand-in/cloudflare.mjs`) only; **nothing was tried on a real Cloudflare account** (16.5).

### 16.1 What the author sees

| Where | What | Wording |
| --- | --- | --- |
| Details → Address, a published tour, connected | `{address} · Use your own address…`; once there is one, `{own address} · Change… · Remove…` (one row for each own address Cloudflare lists for the tour) | K6 |
| The dialog | Title, sentence, the Address field, **Use this address** · Cancel. While Cloudflare is asked: the loading line "Adding {hostname} in Cloudflare…" | K28, K59 |
| Refusals, under the field | Not an address: K62. Domain not in the account: K26 with **Add the domain in Cloudflare ↗**. Used for something else: K27. Cloudflare refuses the token (403): K71, which names no permission (Cloudflare's 403 does not say which one), Cloudflare's own answer under Technical details, **Open Cloudflare to create a token ↗** and **Connect again**. Remove… refused the same way says K71 | K62, K26, K27, K71, K7, K32 |
| After attaching | The own address is the link row: shown, copied by **Copy link**, opened by **Open tour**. Until it serves the tour, K25 above it with **Check again** (loading line "Checking {hostname}…") | K25, K59 |
| Change… | The same dialog. The new address is attached first; the old one is removed only after Cloudflare accepted the new one. If that second step fails: K58 | K58 |
| Remove… | Confirmation K57 (the certificate stays); loading line "Removing {hostname} in Cloudflare…"; the `workers.dev` address is the link again | K57, K59 |
| Your tours on Cloudflare | The own address is the tour's link. Take down: K52 says both addresses stop working (`bothStop`). Delete completely: K60 for each own address. Put it back online: K61 for an own address that could not be attached again | K52, K60, K61 |

The tour keeps working at its `workers.dev` address throughout; an own address is added beside it, never in its place.

**Where the panel's own address comes from.** On every online status check Studio asks Cloudflare which own addresses it lists for the tour's Worker (List Worker Domains), so a project opened on another computer shows them; the project's record (`ownAddress`) is used only offline, and to choose which listed one is shown first. Whether the shown one is ready is read from its version file (`config/site-publication.json` naming this tour's siteId), with no credential.

### 16.2 Token permissions (read 5 December 2026)

| Call | Endpoint | Accepted token permissions, as the API reference lists them | Source |
| --- | --- | --- | --- |
| List Worker Domains | `GET /accounts/{a}/workers/domains` | Workers Metadata Read-Only, Workers Editor, Workers Content Read-Only, Workers Admin, Workers Scripts Write, Workers Scripts Read | [S67] |
| Attach Worker Domain | `PUT /accounts/{a}/workers/domains` (`hostname`, `service`; optional `zone_id`, `zone_name`, `enabled`, `previews_enabled`) | Workers Editor, Workers Admin, Workers Scripts Write | [S32] |
| Detach Worker Domain | `DELETE /accounts/{a}/workers/domains/{domain_id}` | Workers Admin, Workers Scripts Write | [S68] |

No zone permission is named on those three pages. But Cloudflare's **Workers authorization** page (updated 25 November 2026) says: to add, change or remove a Route or Custom Domain "you need `Editor` access to the Worker and `Workers Routes Write` permission for every affected zone", and for API tokens "*Zone* > *Workers Routes* > *Write*, scoped to each affected zone" [S65]; the announcing blog post says the same ("access to the Worker alone is not enough") and that legacy permissions such as Workers Scripts Edit keep working with no deprecation date [S66]. Zone: Read and DNS: Edit are named nowhere for this.

**Decision (revised 5 December 2026, evening, after the owner's test).** First Studio followed the stricter page and its token link asked for Workers Routes: Edit as well. The owner then attached an own address on a zone active in his account using his existing token made by Studio 1.27.0 (Workers, Workers R2 Storage, Account Settings; no zone permission): no new token was needed, the attach succeeded and the tour is served at the own address. So the Workers authorization page's statement did not apply in that case, and for least privilege the token link (`tokenLinks()` in `desktop/cloudflare/links.cjs`) and `PERMISSIONS` are back to the three account permissions; K12 is back to its three cases. If Cloudflare ever refuses an attach or detach with 403, the dialog says plainly that the token is not allowed to do this (K71), without naming a permission Studio cannot know is the missing one, shows Cloudflare's own answer under Technical details, and offers the token page and **Connect again**. Listing the account's zones to offer a choice was not built: it needs Zone: Read, which Studio does not ask for; the typed field is enough.

### 16.3 What Studio sends, and what it never does

- Attach: `{ hostname, service: <the tour's Worker>, previews_enabled: false }`, only for the hostname the author typed (or, on **Put it back online**, one the author attached before and that take down removed). Cloudflare creates the DNS record and an Advanced Certificate itself [S31].
- Before the attach: List Worker Domains by hostname; a hostname Cloudflare lists for any other Worker is refused (K27) **without a write**. Then the Worker's two tags are proved again, then the `PUT`.
- Detach: only a domain Cloudflare lists for this tour's Worker, each after the tags are proved again.
- Take down detaches every own address of the Worker first (an own address keeps serving when `workers.dev` is switched off) and remembers them on this computer (section 7); a token that cannot detach leaves the tour exactly as it was. Delete completely detaches them before deleting the Worker. The certificate stays in both cases (K57, K60) [S31].
- No zone is read, no zone setting is changed, no DNS record is touched by any call of Studio's own.

### 16.4 Not verified against real Cloudflare

- **Settled on the owner's account (5 December 2026):** an attach with a token made by Studio 1.27.0 (no zone permission) works; the address became ready and served the tour; the dialog showed "Adding {hostname} in Cloudflare…" while it waited. One account and one zone only. **Still not verified:** whether Detach accepts such a token, and whether another account (other roles, other zone set-ups) refuses where the Workers authorization page says it may. Either way Studio says so (K71).
- **Cloudflare's refusals.** The status codes and messages for a hostname whose zone is not in the account, for a hostname with an existing DNS record, and for a token Cloudflare refuses are not documented and were not reported from the owner's account. Studio maps 403 to K71, 409 or a message about "already", "in use", "exists", "CNAME" or "DNS record" to K27, and 404 or a message naming a "zone" to K26; anything else is the shared "unexpected" wording with Cloudflare's message in Technical details, and no answer is the shared "no answer" wording. The stand-in's codes are marked invented.
- **What Attach does to a hostname with an A or AAAA record** of the owner's (only CNAME records are documented as refused [S31]). Studio never sends any of the "override" fields Wrangler uses on another endpoint.
- **How long an attach takes to serve** (the owner's became ready; the time was not reported), and what a not-yet-ready address answers (the stand-in answers 525; a real one may not answer at all). Studio treats anything but this tour's version file as "not ready yet".
- Whether deleting a Worker detaches its own addresses by itself (Studio detaches them first anyway), and whether `previews_enabled: false` is accepted on the attach.
- The dashboard link **Add the domain in Cloudflare ↗** (`?to=/:account/add-site`) has not been opened.
- Not reported from a real account yet: **Change…**, **Remove…**, take down and put back online with an own address, and **Change the name…** end to end (16.6).

### 16.5 Trying it on a real account (the owner, a few steps)

1. In Cloudflare, have a domain on the account (Add a domain, then change its nameservers at the registrar, or register one in Cloudflare). Wait until Cloudflare shows it as Active.
2. In Studio, open a tour already published to Cloudflare. Details → **Use your own address…**, type `tour.<your domain>`, **Use this address**.
3. Done by the owner on 5 December 2026: with his token made by 1.27.0 the attach succeeded and no new token was needed. If an attach is ever refused (K71), press **Open Cloudflare to create a token ↗**, check the token's permissions and zones, **Connect again**, and repeat step 2; note what Cloudflare's answer under Technical details said.
4. Expect K25 for a few minutes; press **Check again** until it goes. Open the tour at the new address on a computer and a phone.
5. Details → **Change…** to `tour2.<your domain>`: the first should disappear from Cloudflare's Workers & Pages → the tour → Settings → Domains & Routes.
6. **Remove…**: the link is the `workers.dev` one again. In SSL/TLS → Edge Certificates, see the certificate that stays, and delete it if you like.
7. Optional: Your tours on Cloudflare → Take down… with an own address attached (both stop working), then Put it back online (both work again).

Record what each step showed, without the domain or account names, in `TEST_RESULTS.md` (release gate CF14 step 8).

### 16.6 Changing the `<name>` part of the `workers.dev` address: "Change the name…" (built 5 December 2026)

The owner decided (after reading the first version of this section) that publishing again under the new name is the path Studio offers. Built against the stand-in only.

**Why it is a new site.** The tour's part of `https://<name>.<account>.workers.dev/` is the Worker's name, fixed when the Worker is created [S33]; Cloudflare has no rename. So Studio publishes the same tour again under the new name, as a new Worker, and the old link stops working once the old site is removed. The dialog says this before anything is done (K64).

**Where.** Details → the Cloudflare address row → **Change the name…** (K63), beside **Use your own address…**. With an own address the Cloudflare address keeps a row of its own under the own addresses, and the link refers to that `workers.dev` name.

**The dialog (K64).** What happens, the old link `{old address}` that stops working (with every link, QR code and bookmark to it), the own addresses that move and keep working, or that only an own address survives a new name; when the tour keeps files in storage, "Studio sends {size} of large files again, to new storage for the new name." Then the name field of first setup (K2, K15: free, holds something else, not allowed), checked as typed by the same call. A name that already holds this tour is accepted: it is an earlier attempt under that name, continued. **Publish under the new name** · Cancel. Progress is the publish's own (K4).

**Order of work**, each step safe to stop after:

| Step | What | If it stops or fails here |
| --- | --- | --- |
| a | A first publish of this tour under the new name (`confirm: ['new-name']`): same publishing ID, so the new Worker carries this tour's two tags; the intent is recorded before the first create (issue #32's `pending`); the Worker's tags are proved before every write as in any publish | The record still points at the old site, which is online and complete. The attempt is noted: publishing again to the same name continues it; leaving it, it is offered under "An unfinished publish from this project may have left something in Cloudflare" with Check and remove (leftovers.cjs). The new Worker carries this tour's marks, so it is never refused as "not this tour" |
| b | The new address shows this version's file (the existing check) | Not showing yet: the record stays on the old site, which is online and complete, and what the record will become is kept with the noted attempt. While an attempt is noted and not finished, the panel says so (K69), never "up to date": **Check again** looks at the new address and, once it shows this version, switches the record without sending anything and goes on to step d; **Publish under the new name** finishes it; **Remove the unfinished site** drops it by the unfinished-publish rules (leftovers.cjs) |
| — | The record moves to the new site, and notes the old one (`places.cloudflare.previous`: name, address, publishing ID, own addresses still on it) | — |
| c | Own addresses move: for each one Cloudflare lists for the old Worker, attach to the new Worker first; if Cloudflare refuses because the old one has it, detach from the old, attach to the new, and on failure attach it to the old one again. Both Workers' marks are proved before each write; a hostname listed for any other Worker is not touched | The address stays on the old site; the panel says so (K67) with **Move it now**; the old site is not removed while it holds one |
| d | The panel asks (K65): **Remove the old site** (first) or **Keep both for now** | Remove deletes the old site exactly as **Delete completely** does, only if it carries this tour's tags and publishing ID, proved right before the delete; refused (K68), nothing is deleted and Studio forgets it. Failed: K68 with **Try again**; the old site is still online. Keep both: the old link keeps working; the old site is one more Worker, listed in Your tours on Cloudflare, where it can be removed later |

**Storage: a new bucket, not a rebind (decision and reason).** A bucket's marker (`studio/marker.json`) names one Worker and one publishing ID, and storage refuses a bucket whose marker names another Worker (`other-worker`, storage.cjs). Rebinding the old bucket to the new Worker would mean rewriting that marker, which is the proof of ownership every storage write and every deletion rests on; and with **Keep both** two Workers would read one bucket while its clean-up knows the versions of only one, so it could delete files the old site still serves. So the new name gets its own bucket `<new name>-files`, marked for the new Worker, and the large files are sent again (the dialog gives their size). Removing the old site removes only the bucket whose marker names the old Worker; the new site's bucket is never touched. Cost: the upload of the large files once more, and their storage twice while both sites exist.

**What breaks, said plainly:** every link, QR code and bookmark to the old address, once the old site is removed. Earlier versions (put back) stay with the old site and go with it. The account's part of the address (`<account>`) is never changed by Studio (section 8).

**Not verified against real Cloudflare (in addition to 16.4):**
- That two Workers with the same Studio tags are accepted and listed as expected, and that the new Worker's first version deploys while the old one is live (only the stand-in was used).
- What Attach does with a hostname attached to the other Worker of the same account: moved by the `PUT`, or refused (the stand-in refuses with 409, so the detach-then-attach path is the one tested). Between that detach and attach the own address briefly serves nothing.
- How long the new `workers.dev` address takes to show the tour (step b waits at most 20 s, as any publish).
- Removing the old site relies on Delete completely, whose own gaps are in 12.1.

Not built: a redirect from the old address to the new one (it would need a script on the old Worker, which makes every visit a charged request). If the author changes the name again while an old site is still undecided, the dialog says that it stays online and is listed under Your tours on Cloudflare, where it can be removed (K70); only the latest old site is then noted.
