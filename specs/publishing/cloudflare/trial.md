# Cloudflare trial: one sitting, ninety minutes

A script for an engineer to run with the owner present, signed in on his own Windows computer. It settles what `README.md` section 2.8 lists as unsettled by documentation, on one real tour, and ends with everything it made deleted. Step numbers are the ones `README.md` refers to.

**Rules for the sitting**

- The owner types or pastes the Cloudflare token only into the PowerShell prompt of step 3 and into Cloudflare's own pages. It is never pasted into a chat, an issue, a board, an e-mail, a file in a repository, or this document. The engineer does not ask to see it.
- Nothing private is written down: not the owner's domain, his tour's name, his account's name or ID, or his `workers.dev` name. Results are recorded as numbers and yes/no, in `C:\cf-trial\results.jsonl` (written by the script, which removes the token from anything it writes) and in the sheet at the end. Before results go into the repository, the engineer reads them through for private data.
- Only names starting `cf-trial-` are created. The script refuses to delete a Worker that does not carry its `cf-trial` tag.
- The branch "domain already on Cloudflare" is not tried (the owner has none). It is part of the release gate, plan task CF14.

**Before the sitting (engineer, about 20 minutes, not counted)**

1. On the owner's computer, with his agreement, make `C:\cf-trial`. Unpack the Node 22 (or newer) Windows zip from nodejs.org into `C:\cf-trial\node` (nothing is installed; delete the folder afterwards). Save the script at the end of this document as `C:\cf-trial\cf-trial.mjs`.
2. Have ready: Chrome; the ability to record the screen (Windows: Win+Alt+R in the Game Bar, or any recorder at 30 frames a second); the present host's address of the tour, which the owner opens himself.
3. Prepare the account token link (step 3) by URL-encoding this permission list into it:
   `[{"key":"workers_scripts","type":"edit"},{"key":"workers_r2","type":"edit"},{"key":"account_settings","type":"read"}]`
   giving `https://dash.cloudflare.com/?to=/:account/api-tokens&permissionGroupKeys=%5B%7B%22key%22%3A%22workers_scripts%22%2C%22type%22%3A%22edit%22%7D%2C%7B%22key%22%3A%22workers_r2%22%2C%22type%22%3A%22edit%22%7D%2C%7B%22key%22%3A%22account_settings%22%2C%22type%22%3A%22read%22%7D%5D&name=cf-trial` [S15].
4. In every PowerShell window used below: `cd C:\cf-trial; $env:Path = "C:\cf-trial\node;" + $env:Path`.

## Timetable

| Step | What | Minutes | Running total |
| --- | --- | --- | --- |
| 1 | The tour and the account | 6 | 6 |
| 3 | The token | 7 | 13 |
| 4 | The account's Cloudflare address | 2 | 15 |
| 5 | Protocol probe | 6 | 21 |
| 6 | The real tour as website files (the recommended path) | 15 | 36 |
| 7 | Wrangler (the fallback path) | 4 | 40 |
| 8 | What a visitor's browser gets | 6 | 46 |
| 9 | Storage: switch on, large files, scene files through the Worker | 12 | 58 |
| 10 | Time to first view and full detail, against the present host | 12 | 70 |
| 11 | Republish after a one-line change | 4 | 74 |
| 13 | Put back | 3 | 77 |
| 12 | Optional: a subdomain of his own domain by one CNAME record | 8 | 85 |
| 14 | Clean-up | 5 | 90 |

(Step 2 of the first draft, the account's state, is folded into step 1. Step 12 runs late because its DNS record needs time to take effect while 13 runs; if the owner declines it, the sitting ends at about 82 minutes.)

## Steps

### 1. The tour and the account (6 min)

1. In Studio, publish the tour to **A folder on this computer**, folder `C:\cf-trial\site` (if the new panel is not built yet: File → Export tour, without the launcher). This is the tour exactly as Studio would publish it.
2. In PowerShell: `node -e "const fs=require('fs'),p=require('path');let n=0,b=0,big=[];(function w(d){for(const e of fs.readdirSync(d,{withFileTypes:true})){const f=p.join(d,e.name);if(e.isDirectory())w(f);else{const s=fs.statSync(f).size;n++;b+=s;if(s>25*1048576)big.push(Math.round(s/1048576)+' MB')}}})('site');console.log({files:n,GB:(b/1e9).toFixed(2),over25MiB:big})"`
3. The owner signs in to the Cloudflare dashboard. Look, without writing names: **Workers & Pages** (number of Workers already there; whether "Your subdomain" is set; the plan shown), **Storage & databases → R2** (switched on or not).

**Record:** files, GB, files over 25 MiB and their sizes; Workers already on the account; plan (Free or Paid); subdomain set yes/no; R2 on yes/no.
**Decides:** which row of the recommendation card (README 5.5) this tour falls in. Over 20,000 files on a Free account: step 6 uploads a subset and step 6's refusal is itself a result.

### 3. The token (7 min)

1. The engineer opens the account token link prepared beforehand in the owner's browser.
2. The owner checks that three permissions are listed, then **Continue to summary → Create Token**, then copies the token.
3. In PowerShell the owner runs, and pastes at the prompt (nothing is shown):
   `$s = Read-Host -AsSecureString "Token"; $env:CF_API_TOKEN = [Runtime.InteropServices.Marshal]::PtrToStringAuto([Runtime.InteropServices.Marshal]::SecureStringToBSTR($s)); Remove-Variable s`
4. `node cf-trial.mjs verify`

**Record:** did the form open filled in; the permission labels exactly as shown (Edit or Write); was an account asked for; any notice of permissions not applied; does the token start `cfut_` (yes/no only); `verify` kind (`user` or `account`); seconds from opening the link to a verified token.
**Decides:** the connect screen's wording (K1, K7) and whether Studio opens the account or the user token link (README 2.4). If the account form refuses (for example for lack of a role), repeat with the user token link `https://dash.cloudflare.com/profile/api-tokens?permissionGroupKeys=…&accountId=*&zoneId=all&name=cf-trial` and record why.

### 4. The account's Cloudflare address (2 min)

`node cf-trial.mjs subdomain`. If it reports none, the owner chooses a name and runs `node cf-trial.mjs subdomain --create <name>`; it is then public in every trial link.

**Record:** existed yes/no; creation worked with the three permissions yes/no; error text if not.
**Decides:** whether K16 (the once-per-account name) can be done by Studio or must send the owner to the dashboard.

### 5. Protocol probe (6 min)

Make a five-file site: `mkdir probe; Set-Content probe\index.html "<p>probe</p>"; Set-Content "probe\a b.txt" "space"; Set-Content "probe\c#d.txt" "hash"; Set-Content probe\e.txt "fake hash"; Copy-Item site\config\tour.json probe\`.

1. `node cf-trial.mjs deploy probe --name cf-trial-p --no-module` (a site with no code at all).
   - If it is refused, record Cloudflare's message, then run it again without `--no-module` (the script adds a one-line module).
2. Open the address printed. Fetch `/a%20b.txt`, `/c%23d.txt`, `/tour.json`, `/nothing-here` with `curl.exe -s -o NUL -w "%{http_code} %{content_type}\n" <address>/<path>`.
3. `node cf-trial.mjs deploy probe --name cf-trial-p --fake-hash` (the `.txt` files are declared under random hashes), then fetch `/e.txt` again.

**Record:** no-module accepted yes/no (and the message); status and type of each fetch; whether `/nothing-here` gives 404; whether the fake-hash upload was accepted and what `/e.txt` serves.
**Decides:** whether every tour needs a code module (README 2.2; plan CF5); whether Studio's hash is only a name (fake hash accepted) or checked; whether names need escaping beyond URL encoding.

### 6. The real tour as website files: the recommended path (15 min)

`node cf-trial.mjs deploy site --name cf-trial-a --message "trial first publish"`

Files over 25 MiB go to storage automatically, which needs step 9's switch. If the tour has any and R2 is still off, add `--skip-large`: they are left out for now and sent in step 9.

If step 1 estimates more than 15 minutes for the upload (base64 adds a third; at 40 Mbit/s up, 1 GB takes about 4.5 minutes), publish a copy of the site with all but the first three scenes removed and record the measured rate.

**Record** (from `results.jsonl`): files and bytes as website files; hashing seconds; buckets to send; upload seconds and MB sent; any 429 or 5xx and the waits; deploy seconds; whether `tagsBack` contains `cf-trial`. Open the address in Chrome: does the tour start and does the first scene appear.
**Decides:** decision 1 (website files carry the tour) and the time a first publish takes (the progress wording). A refusal over 20,000 files on Free records the exact message for K33.

### 7. Wrangler, the fallback path (4 min)

With a small copy (`probe` plus `site\index.html` and `site\assets`):
`$env:CLOUDFLARE_API_TOKEN=$env:CF_API_TOKEN; Measure-Command { npx --yes wrangler@4 deploy --assets probe --name cf-trial-w --compatibility-date 2026-12-01 } ; Remove-Item Env:CLOUDFLARE_API_TOKEN`

(If the account ID is asked for, set `$env:CLOUDFLARE_ACCOUNT_ID` from the dashboard's URL without writing it down.)

**Record:** works with the same three permissions yes/no; seconds including the download of Wrangler; how much the npm cache grew (size of `%LocalAppData%\npm-cache` before and after).
**Decides:** whether Wrangler as a child process is a usable fallback (README 2.2). If step 6 failed and this works, plan CF5 switches to bundling Wrangler (plan.md "If the trial goes the other way").

### 8. What a visitor's browser gets (6 min)

On the `cf-trial-a` address, in PowerShell:

```
$u = "<address>"
curl.exe -s -o NUL -D - -H "Accept-Encoding: zstd, br, gzip" "$u/config/tour.json" | Select-String "content-encoding|content-type|cf-cache-status|cache-control|alt-svc"
curl.exe -s -o NUL -D - "$u/<path of one .webp texture of the first scene>" | Select-String "content-type|cf-cache-status|cache-control"
curl.exe -s -o NUL -D - -H "Range: bytes=0-99" "$u/<path of one .webp texture>" | Select-String "HTTP/|content-range|content-length"
```

Fetch the texture twice more and note `cf-cache-status` each time. In Chrome DevTools → Network, right-click the column header and add **Protocol**; reload: note h2 or h3 on the tour's files. If an iPhone or a Mac is to hand, open the tour in Safari and play a scene with audio.

**Record:** encoding of `tour.json` (zstd, br, gzip or none); `alt-svc` offering h3 yes/no; protocol column; cache status first, second, third fetch; range answer (200 or 206); Safari audio plays yes/no/not tried.
**Decides:** README 9.1's "to measure" column; whether audio needs a Worker for range answers (README 12.2).

### 9. Storage: switch on, large files, scene files through the Worker (12 min)

1. `node cf-trial.mjs r2-check`. If storage is off, record the status and message (this is the text Studio will map to `storage-off`, K31). The owner then switches it on: **Storage & databases → R2 → Overview**, completing the checkout. Run `r2-check` again.
2. If the tour has files over 25 MiB: `node cf-trial.mjs deploy site --name cf-trial-a --message "large files in storage"`. The script uploads them in 32 MiB parts and deploys the Worker code that answers them from the bucket.
3. The other shape (scene files in storage, README 4.3), on the same tour: find the folder of the first scene and of its collision pair (`config/hosting.json` and `config/tour.json` name them) and run
   `node cf-trial.mjs deploy site --name cf-trial-r --to-storage "<first scene folder>/,colliders/<first scene id>/"`
4. On `cf-trial-r`, fetch one texture of the first scene: `curl.exe -s -o NUL -D - "<r address>/<texture path>"` (expect `accept-ranges`, no `cf-cache-status` HIT) and with `-H "Range: bytes=0-99"` (expect 206 and `content-range`).
5. **CORS from the real viewer**: open the `cf-trial-a` tour in Chrome, open DevTools → Console, and run `fetch("<r address>/<texture path>").then(r => console.log(r.status, r.headers.get("content-length")))`. The Worker sends `access-control-allow-origin: *` for storage files, so this must print 200 and a length; it stands for a viewer on one origin reading scene files from another.
6. Open the `cf-trial-r` tour: does the first scene load (its files now come from storage through the Worker)?

**Record:** storage message while off; card asked for at checkout yes/no; S3 keys from the token worked yes/no; large-file upload seconds and parts; status and range answers through the Worker; the CORS fetch result; the `cf-trial-r` tour loads yes/no.
**Decides:** that large files can be uploaded with the pasted token (README 2.3, 2.4; plan CF6); the wording of K31; whether the "scene files in storage" shape works with the real viewer, which is what 4.3 falls back to.

### 10. Time to first view and full detail, against the present host (12 min)

Twelve loads: three addresses (the present host; `cf-trial-a`; `cf-trial-r`) × unthrottled and DevTools **Slow 4G** × cold and warm.

For each address and speed:

1. Open a new Incognito window, DevTools → Network, tick **Disable cache** for the cold load, choose the speed, start the screen recording, enter the address, press Enter.
2. Stop the recording when the network list stops growing. In the Console run:
   `copy(JSON.stringify((()=>{const r=performance.getEntriesByType('resource');const p={};r.forEach(e=>p[e.nextHopProtocol]=(p[e.nextHopProtocol]||0)+1);return{requests:r.length,lastResponseMs:Math.round(Math.max(...r.map(e=>e.responseEnd))),protocols:p}})()))`
   and paste the result into the sheet.
3. Untick **Disable cache** and reload for the warm load; run the snippet again.

From the recording, read the time from Enter to the first frame with splats visible (first view). The snippet's `lastResponseMs` is full detail.

**Record:** for each of the twelve: first view (s), full detail (s), requests, protocols. Note the owner's connection (a speed test figure) and the time of day.
**Decides:** whether Cloudflare improves first-visit time (#25) and slow-connection behaviour (#26), and whether storage through the Worker is slower than website files, which settles "would R2 be faster" for this tour by measurement (README 2.9).

### 11. Republish after a one-line change (4 min)

In Studio, change one bubble's text and publish again to the folder `C:\cf-trial\site`. Then:
`node cf-trial.mjs deploy site --name cf-trial-a --two-step --message "one line"` and `node cf-trial.mjs versions cf-trial-a`.

**Record:** buckets and files sent (expected: one bucket, one or two files); seconds from start to deployed; whether both versions show and whether the message comes back in `versions`.
**Decides:** that "only what changed" holds on the real service (README 3.4's fifteen-second target); that the two-call route works (README 2.2); that the version list can show Studio's labels on another computer (README 3.6).

### 13. Put back (3 min)

`node cf-trial.mjs versions cf-trial-a`, take the id of the version before the newest, then `node cf-trial.mjs rollback cf-trial-a <id>` and, every ten seconds, `curl.exe -s "<a address>/config/tour.json" | Select-String "<the changed text>"` until it is gone. If the tour has large files, fetch one of them after the put-back.

**Record:** seconds until the old text is served; large file still served after the put-back yes/no/not applicable.
**Decides:** K21's "normally takes less than a minute"; that storage files stay consistent with a put-back (README 2.6).

### 12. Optional: a subdomain of his own domain by one CNAME record (8 min)

Only if the owner chooses to on the day. It shows the one route to an address on his present domain without moving it (README 2.5 option 3, Pages).

1. `$env:CLOUDFLARE_API_TOKEN=$env:CF_API_TOKEN; npx --yes wrangler@4 pages project create cf-trial-pages --production-branch main; npx --yes wrangler@4 pages deploy probe --project-name cf-trial-pages; Remove-Item Env:CLOUDFLARE_API_TOKEN` (if the token lacks a Pages permission, record the message; the owner then creates the project in the dashboard: **Workers & Pages → Create → Pages → Upload assets**, uploading the `probe` folder).
2. In the dashboard: **Workers & Pages → cf-trial-pages → Custom domains → Set up a custom domain**, enter a subdomain of his domain chosen on the day, **Continue**.
3. At his DNS provider, the owner adds one CNAME record from that subdomain to `cf-trial-pages.pages.dev`.
4. Run step 13 while waiting. Then open `https://<that subdomain>/` and check the certificate.

**Record:** minutes from the record to a working HTTPS page; any step that was unclear; whether the token's permissions were enough to create the project (expected: no, Pages is a different permission).
**Decides:** decision 2 (whether a Pages host is worth adding for this address).

### 14. Clean-up (5 min)

1. `node cf-trial.mjs delete cf-trial-a cf-trial-r cf-trial-p cf-trial-w` (Workers and their `-files` buckets; it refuses anything without the `cf-trial` tag; `cf-trial-w` was made by Wrangler and has no tag: delete it in the dashboard, **Workers & Pages → cf-trial-w → Settings → Delete**).
2. `node cf-trial.mjs list` must show no Workers.
3. If step 12 ran: dashboard **Workers & Pages → cf-trial-pages → Settings → Delete project**; the owner removes the CNAME record at his provider.
4. The owner deletes the token: **My Profile → API Tokens** (or the account's **API Tokens**) → `cf-trial` → **Delete**. Close the PowerShell windows (the variable goes with them). Delete `C:\cf-trial` after copying `results.jsonl` (read it through for private data first).
5. What remains, by design, and is recorded: the account's `workers.dev` name if step 4 created it; R2 switched on (no fee within the allowance; the owner may leave it). Ask the owner whether to leave them.

**Record:** every item gone yes/no; anything that could not be deleted and why.
**Decides:** that Studio's "Delete completely" (README 5.6) can remove all it made, and what it must say remains.

## The three most decisive steps

1. **Step 6**: whether the real tour goes up as website files in reasonable time. It decides the shape (decision 1); everything else follows from it.
2. **Step 10**: first view and full detail against the present host, and website files against storage. It answers #25, #26 and "would R2 be faster" with numbers.
3. **Step 9**: whether the pasted token yields storage credentials and the Worker serves storage with ranges and CORS. It decides how large files are uploaded and whether the fallback shape is real.

## What each result changes

| Result | Changes |
| --- | --- |
| Step 5: an upload with no code is refused | Every tour gets the one-line module; plan CF5 adds it; nothing visible changes |
| Step 5: a fake hash is accepted | Studio's hash is a name only; keep the documented SHA-256 example; note that Cloudflare does not check content |
| Step 6: refused, very slow, or the tour does not load | README 4.3: scene folders go to storage; plan "If the trial goes the other way" |
| Step 7 works where 6 failed | Wrangler as a child process becomes the upload path (plan CF5's alternative) |
| Step 8: no compression or no h3 on `workers.dev` | README 9.1 says so; the guided setup's "own address" row gains "adds HTTP/3" where step 8 shows the difference |
| Step 8: Safari audio does not play | Tours with audio get a Worker route for media with range answers (README 12.2) |
| Step 9: S3 keys do not work from the pasted token | Large files go through the REST object call (300 MiB cap in Wrangler; README 2.3) or the user creates R2 keys: a second paste. Decide before plan CF6 |
| Step 10: storage through the Worker is not slower than website files | README 2.9's answer gains the measured figures; the recommendation does not change, because storage through the Worker costs a request per file |
| Step 10: Cloudflare is not faster than the present host | The tile's sentence (C5) loses "fast"; #25 and #26 stay viewer work |
| Step 11: more than a few files sent after a one-line change | Find why before plan CF4 (hash cache) is accepted |
| Step 12 done and liked | Decision 2: add the Pages host (plan CF12b) |

## Results sheet

Fill in on the day. Numbers and yes/no only.

| Step | Item | Result |
| --- | --- | --- |
| 1 | Files / GB / files over 25 MiB | |
| 1 | Plan; Workers already there; R2 on | |
| 3 | Form filled; labels (Edit/Write); account asked; token kind; seconds | |
| 4 | Address name existed; created by token | |
| 5 | No-module accepted; space and `#` names; 404; fake hash | |
| 6 | Website files; MB sent; upload s; deploy s; 429s | |
| 7 | Wrangler works; seconds; cache MB | |
| 8 | Encoding; h3; cache status 1/2/3; range; Safari audio | |
| 9 | Storage message when off; card asked; S3 keys; large file s; range 206; CORS; `cf-trial-r` loads | |
| 10 | First view / full detail, present host: cold, warm, Slow 4G cold, Slow 4G warm | |
| 10 | The same, `cf-trial-a` | |
| 10 | The same, `cf-trial-r` | |
| 11 | Files sent; seconds; message read back | |
| 13 | Seconds to old version; large file after put-back | |
| 12 | Minutes to HTTPS (optional) | |
| 14 | All gone; what remains | |

## The script: `cf-trial.mjs`

Not part of Studio, and not run against Cloudflare by its author. Its request signing was checked against the published AWS Signature Version 4 example for S3 (same signature). It follows README 2.2 and 2.3: the documented upload session, buckets in base64 three at a time with waits on 429, the version with tags and a message, `workers.dev` on and previews off; storage through the S3 interface with keys derived from the token, multipart in 32 MiB parts, `HEAD` first. For the trial only, storage files keep their website paths (the Worker answers any path that is not a website file from the bucket), so no configuration is rewritten; Studio itself uses `/_big/<hash>/` names (README 3.2).

```js
// cf-trial.mjs: trial script for specs/publishing/cloudflare/trial.md. Not part of Studio.
// Node 22 or newer. No packages. Reads the token from the environment variable CF_API_TOKEN only.
// Writes results (never the token) to results.jsonl in the current folder.
import { createHash, createHmac, randomBytes } from 'node:crypto';
import { readFile, readdir, stat, appendFile } from 'node:fs/promises';
import path from 'node:path';

const API = 'https://api.cloudflare.com/client/v4';
const TOKEN = process.env.CF_API_TOKEN;
const LIMIT = 25 * 1024 * 1024;
const PART = 32 * 1024 * 1024;
const TAG = 'cf-trial';
if (!TOKEN) { console.error('Set CF_API_TOKEN first (trial.md step 3).'); process.exit(1); }

const t0 = Date.now();
const secs = () => ((Date.now() - t0) / 1000).toFixed(1);
const redact = (text) => String(text).split(TOKEN).join('[token]').replace(/cfut_[A-Za-z0-9_-]+/g, '[token]').replace(/eyJ[A-Za-z0-9_.-]{20,}/g, '[jwt]');
async function record(step, data) { const line = JSON.stringify({ at: new Date().toISOString(), step, ...data }); console.log(redact(line)); await appendFile('results.jsonl', redact(line) + '\n'); }

async function api(method, route, { body, form, bearer = TOKEN, raw = false } = {}) {
  for (let attempt = 1; ; attempt++) {
    const headers = { Authorization: `Bearer ${bearer}` };
    let payload = form;
    if (body !== undefined) { headers['Content-Type'] = 'application/json'; payload = JSON.stringify(body); }
    const res = await fetch(API + route, { method, headers, body: payload, redirect: 'error' });
    if ((res.status === 429 || res.status >= 500) && attempt < 6) {
      const wait = Number(res.headers.get('retry-after')) || 2 ** attempt;
      console.log(`  ${res.status} on ${method} ${route}; waiting ${wait}s`);
      await new Promise((r) => setTimeout(r, wait * 1000));
      continue;
    }
    const json = await res.json().catch(() => ({}));
    if (raw) return { status: res.status, json };
    if (!res.ok || json.success === false) throw new Error(`${method} ${route} -> ${res.status} ${redact(JSON.stringify(json.errors || json))}`);
    return json.result;
  }
}

let ACCOUNT = process.env.CF_ACCOUNT_ID;
async function account() {
  if (ACCOUNT) return ACCOUNT;
  const list = await api('GET', '/accounts');
  if (list.length !== 1) { console.log('Accounts:', list.map((a) => a.id + ' ' + a.name).join(' | ')); throw new Error('Set CF_ACCOUNT_ID to one of these.'); }
  return (ACCOUNT = list[0].id);
}
async function tokenId() {
  const user = await api('GET', '/user/tokens/verify', { raw: true });
  if (user.json.success) return { id: user.json.result.id, kind: 'user' };
  const acc = await api('GET', `/accounts/${await account()}/tokens/verify`, { raw: true });
  if (acc.json.success) return { id: acc.json.result.id, kind: 'account' };
  throw new Error('Token not accepted by either verify call');
}

const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.wasm': 'application/wasm', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.svg': 'image/svg+xml', '.ico': 'image/x-icon', '.mp3': 'audio/mpeg', '.m4a': 'audio/mp4', '.wav': 'audio/wav', '.ogg': 'audio/ogg', '.mp4': 'video/mp4', '.webm': 'video/webm', '.txt': 'text/plain; charset=utf-8', '.md': 'text/plain; charset=utf-8', '.woff2': 'font/woff2', '.sog': 'application/octet-stream', '.bin': 'application/octet-stream' };
const typeOf = (file) => TYPES[path.extname(file).toLowerCase()] || 'application/octet-stream';
const SKIP = new Set(['Launch Tour.exe', '.spark-tour-publish.json']);

async function walk(root, dir = root, out = []) {
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) await walk(root, full, out);
    else if (!SKIP.has(entry.name)) out.push({ full, rel: path.relative(root, full).split(path.sep).join('/'), size: (await stat(full)).size });
  }
  return out;
}

// ---- S3 (R2) signing, AWS Signature Version 4 ----
const sha256hex = (data) => createHash('sha256').update(data).digest('hex');
const hmac = (key, data) => createHmac('sha256', key).update(data).digest();
const enc = (s) => encodeURIComponent(s).replace(/[!'()*]/g, (c) => '%' + c.charCodeAt(0).toString(16).toUpperCase());
let S3;
async function s3keys() { if (!S3) { const { id } = await tokenId(); S3 = { id, secret: sha256hex(TOKEN), host: `${await account()}.r2.cloudflarestorage.com` }; } return S3; }
async function s3(method, bucket, key = '', query = {}, body = Buffer.alloc(0), extra = {}) {
  const { id, secret, host } = await s3keys();
  const now = new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
  const day = now.slice(0, 8);
  const uri = '/' + [bucket, ...key.split('/')].filter((x) => x !== '').map(enc).join('/');
  const qs = Object.keys(query).sort().map((k) => `${enc(k)}=${enc(query[k])}`).join('&');
  const payloadHash = sha256hex(body);
  const headers = { host, 'x-amz-content-sha256': payloadHash, 'x-amz-date': now, ...extra };
  const names = Object.keys(headers).map((h) => h.toLowerCase()).sort();
  const lower = Object.fromEntries(Object.entries(headers).map(([k, v]) => [k.toLowerCase(), String(v).trim()]));
  const canonical = [method, uri, qs, names.map((h) => `${h}:${lower[h]}\n`).join(''), names.join(';'), payloadHash].join('\n');
  const scope = `${day}/auto/s3/aws4_request`;
  const toSign = ['AWS4-HMAC-SHA256', now, scope, sha256hex(canonical)].join('\n');
  const kSigning = hmac(hmac(hmac(hmac('AWS4' + secret, day), 'auto'), 's3'), 'aws4_request');
  const signature = createHmac('sha256', kSigning).update(toSign).digest('hex');
  const sendHeaders = { ...headers, Authorization: `AWS4-HMAC-SHA256 Credential=${id}/${scope}, SignedHeaders=${names.join(';')}, Signature=${signature}` };
  delete sendHeaders.host;
  const res = await fetch(`https://${host}${uri}${qs ? '?' + qs : ''}`, { method, headers: sendHeaders, body: body.length ? body : undefined, redirect: 'error' });
  const text = method === 'HEAD' ? '' : await res.text();
  return { status: res.status, text, headers: res.headers };
}
async function putObject(bucket, key, file, size, type) {
  const head = await s3('HEAD', bucket, key);
  if (head.status === 200) return 'present';
  if (size <= PART) {
    const r = await s3('PUT', bucket, key, {}, await readFile(file), { 'content-type': type });
    if (r.status !== 200) throw new Error(`PutObject ${key} -> ${r.status} ${r.text.slice(0, 300)}`);
    return 'sent';
  }
  const created = await s3('POST', bucket, key, { uploads: '' }, Buffer.alloc(0), { 'content-type': type });
  const uploadId = /<UploadId>([^<]+)<\/UploadId>/.exec(created.text)?.[1];
  if (!uploadId) throw new Error(`CreateMultipartUpload -> ${created.status} ${created.text.slice(0, 300)}`);
  const handle = await (await import('node:fs/promises')).open(file);
  const parts = [];
  try {
    for (let n = 1, offset = 0; offset < size; n++, offset += PART) {
      const length = Math.min(PART, size - offset);
      const chunk = Buffer.alloc(length);
      await handle.read(chunk, 0, length, offset);
      const md5 = createHash('md5').update(chunk).digest('base64');
      const r = await s3('PUT', bucket, key, { partNumber: String(n), uploadId }, chunk, { 'content-md5': md5 });
      if (r.status !== 200) throw new Error(`UploadPart ${n} -> ${r.status} ${r.text.slice(0, 300)}`);
      parts.push(`<Part><PartNumber>${n}</PartNumber><ETag>${r.headers.get('etag')}</ETag></Part>`);
      process.stdout.write(`  part ${n} of ${Math.ceil(size / PART)}\r`);
    }
  } finally { await handle.close(); }
  const xml = Buffer.from(`<CompleteMultipartUpload>${parts.join('')}</CompleteMultipartUpload>`);
  const done = await s3('POST', bucket, key, { uploadId }, xml, { 'content-type': 'application/xml' });
  if (done.status !== 200) throw new Error(`CompleteMultipartUpload -> ${done.status} ${done.text.slice(0, 300)}`);
  return 'sent';
}
async function emptyBucket(bucket) {
  for (;;) {
    const list = await s3('GET', bucket, '', { 'list-type': '2', 'max-keys': '1000' });
    if (list.status === 404) return 0;
    const keys = [...list.text.matchAll(/<Key>([^<]+)<\/Key>/g)].map((m) => m[1].replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'"));
    if (!keys.length) return 0;
    const esc = (k) => k.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    const xml = Buffer.from(`<Delete><Quiet>true</Quiet>${keys.map((k) => `<Object><Key>${esc(k)}</Key></Object>`).join('')}</Delete>`);
    const r = await s3('POST', bucket, '', { delete: '' }, xml, { 'content-md5': createHash('md5').update(xml).digest('base64'), 'content-type': 'application/xml' });
    if (r.status !== 200) throw new Error(`DeleteObjects -> ${r.status} ${r.text.slice(0, 300)}`);
  }
}

// The Worker code used when some files are in storage: it answers any path that is not a website file from the bucket.
const WORKER = `export default {
  async fetch(request, env) {
    if (request.method !== 'GET' && request.method !== 'HEAD') return new Response('Method not allowed', { status: 405 });
    const key = decodeURIComponent(new URL(request.url).pathname.slice(1));
    const range = request.headers.get('range');
    const object = request.method === 'HEAD' ? await env.FILES.head(key) : await env.FILES.get(key, range ? { range: request.headers } : {});
    if (!object) return new Response('Not found', { status: 404 });
    const headers = new Headers();
    object.writeHttpMetadata(headers);
    headers.set('etag', object.httpEtag);
    headers.set('accept-ranges', 'bytes');
    headers.set('access-control-allow-origin', '*');
    headers.set('timing-allow-origin', '*');
    if (range && object.range) {
      const offset = object.range.suffix !== undefined ? object.size - object.range.suffix : (object.range.offset ?? 0);
      const length = object.range.length ?? (object.size - offset);
      headers.set('content-range', 'bytes ' + offset + '-' + (offset + length - 1) + '/' + object.size);
      return new Response(object.body, { status: 206, headers });
    }
    headers.set('content-length', String(object.size));
    return new Response(request.method === 'HEAD' ? null : object.body, { headers });
  }
};`;

async function deploy(dir, name, { toStorage = [], noModule = false, twoStep = false, message = '', fakeHash = false, skipLarge = false } = {}) {
  const a = await account();
  const files = (await walk(dir)).filter((f) => !(skipLarge && f.size > LIMIT));
  const inStorage = (f) => f.size > LIMIT || toStorage.some((p) => f.rel === p || f.rel.startsWith(p.replace(/\/?$/, '/')));
  const assets = files.filter((f) => !inStorage(f));
  const stored = files.filter(inStorage);
  await record('deploy-start', { name, files: files.length, assets: assets.length, assetBytes: assets.reduce((n, f) => n + f.size, 0), stored: stored.length, storedBytes: stored.reduce((n, f) => n + f.size, 0) });
  const bucket = `${name}-files`;
  if (stored.length) {
    const exists = await api('GET', `/accounts/${a}/r2/buckets/${bucket}`, { raw: true });
    if (exists.status === 404) await api('POST', `/accounts/${a}/r2/buckets`, { body: { name: bucket } });
    let sent = 0, present = 0;
    const queue = [...stored];
    await Promise.all(Array.from({ length: 8 }, async () => { for (let f; (f = queue.shift()); ) (await putObject(bucket, f.rel, f.full, f.size, typeOf(f.rel))) === 'sent' ? sent++ : present++; }));
    await record('storage-done', { bucket, sent, present, seconds: secs() });
  }
  const manifest = {}, byHash = new Map();
  for (const f of assets) {
    const content = await readFile(f.full);
    let hash = sha256hex(content.toString('base64') + path.extname(f.rel).slice(1)).slice(0, 32);
    if (fakeHash && f.rel.endsWith('.txt')) hash = randomBytes(16).toString('hex');
    manifest['/' + f.rel] = { hash, size: f.size };
    byHash.set(hash, f);
  }
  await record('hashed', { seconds: secs() });
  const session = await api('POST', `/accounts/${a}/workers/scripts/${name}/assets-upload-session`, { body: { manifest } });
  const buckets = session.buckets || [];
  await record('session', { bucketsToSend: buckets.length, filesToSend: buckets.flat().length, seconds: secs() });
  let completion = session.jwt, done = 0, bytes = 0;
  const queue = [...buckets];
  await Promise.all(Array.from({ length: 3 }, async () => {
    for (let list; (list = queue.shift()); ) {
      const form = new FormData();
      for (const hash of list) { const f = byHash.get(hash); const b64 = (await readFile(f.full)).toString('base64'); bytes += b64.length; form.append(hash, new Blob([b64], { type: typeOf(f.rel) }), hash); }
      const result = await api('POST', `/accounts/${a}/workers/assets/upload?base64=true`, { form, bearer: session.jwt });
      if (result?.jwt) completion = result.jwt;
      process.stdout.write(`  buckets ${++done} of ${buckets.length}, ${(bytes / 1e6).toFixed(0)} MB sent (base64)\r`);
    }
  }));
  await record('uploaded', { buckets: buckets.length, base64Bytes: bytes, seconds: secs() });
  const headersText = '/*\n  X-Content-Type-Options: nosniff\n';
  const metadata = {
    compatibility_date: '2026-12-01',
    assets: { jwt: completion, config: { html_handling: 'auto-trailing-slash', not_found_handling: 'none', _headers: headersText } },
    tags: [TAG],
    bindings: stored.length ? [{ type: 'r2_bucket', name: 'FILES', bucket_name: bucket }] : [],
  };
  if (!noModule || stored.length) metadata.main_module = 'worker.js';
  if (message) metadata.annotations = { 'workers/message': message, 'workers/tag': 'trial' };
  const form = new FormData();
  form.append('metadata', new Blob([JSON.stringify(metadata)], { type: 'application/json' }));
  if (metadata.main_module) form.append('worker.js', new Blob([stored.length ? WORKER : "export default { fetch() { return new Response('Not found', { status: 404 }); } };"], { type: 'application/javascript+module' }), 'worker.js');
  if (twoStep) {
    const version = await api('POST', `/accounts/${a}/workers/scripts/${name}/versions`, { form });
    const id = version.id || version.version?.id;
    await api('POST', `/accounts/${a}/workers/scripts/${name}/deployments`, { body: { strategy: 'percentage', versions: [{ version_id: id, percentage: 100 }] } });
    await record('deployed-two-step', { versionId: id, seconds: secs() });
  } else {
    const result = await api('PUT', `/accounts/${a}/workers/scripts/${name}`, { form });
    await record('deployed', { tagsBack: result.tags, seconds: secs() });
    await api('POST', `/accounts/${a}/workers/scripts/${name}/subdomain`, { body: { enabled: true, previews_enabled: false } });
  }
  const sub = await api('GET', `/accounts/${a}/workers/subdomain`);
  await record('address', { address: `https://${name}.${sub.subdomain}.workers.dev/` });
}

const [command, ...args] = process.argv.slice(2);
const opt = (flag) => { const i = args.indexOf(flag); return i >= 0 ? args[i + 1] : undefined; };
const has = (flag) => args.includes(flag);
try {
  if (command === 'verify') { const t = await tokenId(); await record('verify', { kind: t.kind, account: await account() ? 'found' : 'none' }); }
  else if (command === 'subdomain') {
    const a = await account();
    const now = await api('GET', `/accounts/${a}/workers/subdomain`, { raw: true });
    if (now.json.success) await record('subdomain', { exists: true });
    else if (opt('--create')) { await api('PUT', `/accounts/${a}/workers/subdomain`, { body: { subdomain: opt('--create') } }); await record('subdomain', { created: true }); }
    else await record('subdomain', { exists: false, status: now.status, errors: now.json.errors });
  }
  else if (command === 'deploy') await deploy(args[0], opt('--name'), { toStorage: (opt('--to-storage') || '').split(',').filter(Boolean), noModule: has('--no-module'), twoStep: has('--two-step'), message: opt('--message') || '', fakeHash: has('--fake-hash'), skipLarge: has('--skip-large') });
  else if (command === 'r2-check') { const r = await s3('GET', '', ''); await record('r2-check', { status: r.status, body: r.status === 200 ? 'ok' : redact(r.text.slice(0, 300)) }); }
  else if (command === 'versions') { const v = await api('GET', `/accounts/${await account()}/workers/scripts/${args[0]}/versions`); for (const item of (v.items || v)) console.log(item.id, item.number, item.metadata?.created_on, JSON.stringify(item.annotations || {})); }
  else if (command === 'deployments') { const d = await api('GET', `/accounts/${await account()}/workers/scripts/${args[0]}/deployments`); console.log(JSON.stringify(d.deployments?.[0]?.versions)); }
  else if (command === 'rollback') { await api('POST', `/accounts/${await account()}/workers/scripts/${args[0]}/deployments`, { body: { strategy: 'percentage', versions: [{ version_id: args[1], percentage: 100 }] } }); await record('rollback', { name: args[0], seconds: secs() }); }
  else if (command === 'list') { const l = await api('GET', `/accounts/${await account()}/workers/scripts?tags=${TAG}:yes`); await record('list', { tagged: l.map((s) => s.id) }); }
  else if (command === 'delete') {
    const a = await account();
    for (const name of args) {
      const settings = await api('GET', `/accounts/${a}/workers/scripts/${name}/settings`, { raw: true });
      const tags = settings.json.result?.tags || [];
      if (settings.status === 200 && !tags.includes(TAG)) { console.log(`${name} does not carry the ${TAG} tag; not deleted.`); continue; }
      if (settings.status === 200) await api('DELETE', `/accounts/${a}/workers/scripts/${name}?force=true`);
      const bucket = await api('GET', `/accounts/${a}/r2/buckets/${name}-files`, { raw: true });
      if (bucket.status === 200) { await emptyBucket(`${name}-files`); await api('DELETE', `/accounts/${a}/r2/buckets/${name}-files`); }
      await record('delete', { name, worker: settings.status === 200, bucket: bucket.status === 200 });
    }
  }
  else console.log('Commands: verify | subdomain [--create NAME] | deploy DIR --name NAME [--to-storage a/,b/] [--no-module] [--two-step] [--message TEXT] [--fake-hash] [--skip-large] | r2-check | versions NAME | deployments NAME | rollback NAME VERSION_ID | list | delete NAME...');
} catch (error) { await record('error', { command, message: redact(error.message) }); process.exitCode = 1; }
```
