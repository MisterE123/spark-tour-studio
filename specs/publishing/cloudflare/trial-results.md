# Cloudflare static assets trial

Test account: `<account>`, a new free account. The owner ran the deployment experiment; the visitor comparison required no sign-in. Neither the token, account ID, account name, nor trial address is included here. No production deployment or migration was performed as part of this trial.

## Deployment measurements

| Run | Files / input bytes | Hashing (s) | Session ready (s) | Files requested / buckets | Upload complete (s) | Base64 bytes sent | Deployment complete (s) |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Small fixture | 5 / 528,067 | 0.4 | 1.9 | 5 / 3 | 4.0 | 704,096 | 4.5 |
| Small fixture follow-up | 5 / 528,067 | 0.4 | 1.6 | 3 / 3 | 3.3 | 36 | 3.8 |
| Whole tour | 7,811 / 3,290,788,644 | 85.0 | 88.3 | 7,806 / 78 | 2,083.8 | 4,376,250,252 | 2,084.3 |
| One-byte change, two-step deploy | 7,811 / 3,290,788,647 | 11.0 | 14.4 | 1 / 1 | 16.1 | 704,044 | 17.3 |

Times in the table are elapsed from the start of each run, not additive. The full transfer itself took 1,995.5 seconds, about 2.19 MB/s of base64, with no HTTP 429 or 5xx reported. None of the 7,811 files exceeded 25 MiB; none went to R2. A rollback API call took 0.8 seconds and the first fetch afterwards served the old file. Versions listed both messages.

## What the owner observed

- The token link prefilled the name, Entire Account and three permissions: Workers R2 Storage Edit, Workers Scripts Edit (marked Legacy), and Account Settings Read. There was no account chooser. With no expiry set, the form defaulted to No expiration. Presets were 7, 30 or 90 days, 1 year, and custom. The owner's final requirement is a seven-day expiry. If the template cannot preselect it, the connection screen should tell the user to choose 7 days. Expiry means sign-in is needed, not that a deployment changed.
- Verification reported an account token. Redaction must cover both Cloudflare token prefixes at any length as well as the exact active value; add unit tests before integrating token use. The owner later verified the current permissions with a creation, deploy and delete: Workers Admin, Workers R2 Storage Edit and Account Settings Read. Workers Editor cannot create or delete; no legacy grant was used. CF2 should verify that its template preselects Workers Admin.
- The new account already had a workers.dev subdomain. A static-assets-only deployment worked with no code module. A fresh deployment after deleting the tiny fixture requested all five assets again. The repeat Admin-token fixture hashed at 0.4 s, created the session at 1.8 s, finished uploading at 4.7 s and finished deploying at 5.2 s. An intentionally wrong asset hash was accepted; Studio must compute its own hashes correctly.
- Filenames with spaces and # worked, JSON returned application/json, and an unknown path returned 404.
- The visitor response compressed tour.json with zstd and advertised HTTP/3 with Alt-Svc. A WebP request changed from edge MISS to HIT, but the response still said `public, max-age=0, must-revalidate`. Give immutable assets browser cache lifetimes only when their URLs change with content. A Range request on the static-asset route returned 200 with the entire file; the R2 large-file route must implement Range itself, and audio seeking still needs a test.
- Wrangler fallback, R2, and custom CNAME were not tested. The R2 UI requested a subscription (showing zero due at setup, not a guarantee of zero future charges). Test the large-file route separately before relying on it.
- Cleanup should target only the exact resources verified as created by the trial; don't run a bulk delete against a name that could refer to an existing bucket.

## Visitor comparison, full-speed line

A = trial on Cloudflare Workers static assets (`<account>`); B = current public host. Cold Chrome processes on Techbox with an RTX 3090 and WebGPU enabled, 1280×800 viewport, `?diagnostics=1`. Runs alternated A, B, A, B, A, B. The welcome button was tested for actionability. First view is the observer's elapsed time from Enter to `window.tourRuntime.ready`. Detail is the first continuous three seconds with no detail load, excluding intentional holds, measured from Enter and capped at 120 s. It is not a claim that the entire tour downloaded. Traffic is approximate CDP encoded transfer in decimal MB since navigation, including partial transfers; request counts are requests started.

| Host / run | Welcome (ms) | Enter → first view (ms) | Detail | Splats drawn at 120 s | MB / requests by 120 s | Completed SOG requests by protocol |
| --- | ---: | ---: | --- | ---: | --- | --- |
| A1 | 6,652 | 13,185 | Capped | 2,285,782 | 311.38 / 600 | 494 h3 |
| B1 | 10,152 | Not observed (50 s guard) | Not measured | n/a | n/a | n/a |
| A2 | 7,154 | 13,195 | Capped | 2,281,590 | 295.33 / 568 | 472 h3 |
| B2 | 7,311 | 33,421 | Capped | 548,367 | 59.57 / 131 | 91 h2 |
| A3 | 6,614 | 12,497 | Capped | 2,350,743 | 326.98 / 632 | 518 h3 |
| B3 | 7,782 | 27,425 | Capped | 1,290,235 | 113.94 / 241 | 176 h2 |
| A median | 6,652 | 13,185 | Capped | 2,285,782 | 311.38 / 600 | h3 |
| B median | 7,782 | 33,421 with B1 censored | Not reached in measured runs | n/a | n/a | h2 |

A was 1.13 s faster for median welcome and 20.24 s faster from Enter to first view (about 2.5× as fast). At the detail cap, A consistently drew more than either measured B run; A3 reached zero in-flight jobs but did not stay there for three seconds before the cap. Before first view successful runs transferred 30.9–33.8 MB on A and 28.2–30.6 MB on B. Start scene ID, relative SOG manifest path and rendering preset matched; colliders in the two exports had different paths. The viewer builds and authored exports were not confirmed byte-identical. This estimates the visitor experience from Techbox; it does not isolate the effect of HTTP/3 or predict performance from other locations.


## Visitor comparison, throttled

Chrome CDP limited download and upload to the stated decimal kB/s and injected 40 ms of latency, one cold A/B pair per rate. After the six full-speed positions, the harness resumed with a full 120 s first-view allowance. Both host runs at 500 kB/s clicked Free fly as soon as the first view was ready; the 2,000 kB/s and full-speed runs stayed in Viewpoints. The 500 kB/s cap figures therefore describe a different mode and should not be compared directly with the faster-line splat counts.

| kB/s | Host | Welcome (ms) | Enter → first view (ms) | Free fly click → mode entry (ms)¹ | Detail | Splats at 120 s | MB / requests by 120 s | Completed SOG requests |
| ---: | --- | ---: | ---: | ---: | --- | ---: | --- | --- |
| 2,000 | A | 7,117 | 18,642 | not clicked | Capped | 2,217,160 | 236.84 / 448 | 368 h3 |
| 2,000 | B | 8,704 | 50,843 | not clicked | Capped | 1,198,261 | 111.21 / 233 | 170 h2 |
| 500 | A | 7,401 | 71,730 | 12,182 | Capped | 612,519 | 60.09 / 170 | 91 h3 |
| 500 | B | 7,769 | 71,124 | 12,351 | Capped | 511,355 | 61.80 / 168 | 103 h2 |

¹ Measured from the Free fly click to the runtime entering Free fly, rounded by the polling interval. In both runs collision was loading at the click and ready by the cap. The binary collision transfers were both about 5.91 MB.

At 2,000 kB/s, A reached first view 32.20 s sooner and drew 1.85× as many splats at the detail cap. At 500 kB/s, B reached first view 0.61 s sooner, while A entered Free fly 0.17 s sooner after the click. Those differences in one run per host are not a dependable winner. Each needed 36–37 MB of total transfer by first view at that rate; reducing the startup payload is the next lever for slower visitors. No successful browser run recorded page exceptions or failed network requests.

Reproduce with `node scripts/remote-tour-timing.mjs https://host-a/ https://host-b/`. Set `SPARK_TEST_BROWSER_CHANNEL=chrome` to match the trial. The script uses a new browser process per run and writes JSON lines to stdout. Keep raw output local: it can include asset paths from supplied tours.
