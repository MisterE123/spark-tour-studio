// Keep these strings in sync with specs/publishing/README.md section 6.
export const publishWording = {
  "E1": "Publish",
  "E2": "Changes not published yet",
  "E3": "Published and up to date",
  "E4": "Publish tour…",
  "E5": "Tour history",
  "E6": "Publishing help",
  "E7": "PUBLISH TOUR",
  "E8": "Close",
  "C1": "Publish this tour",
  "C2": "Choose where it goes. You can use more than one.",
  "C3": "A folder on this computer — The complete tour in a folder, with a launcher that runs it on any Windows PC without internet. Hand it over, or upload it to a host yourself.",
  "C4": "GitHub — The tour's website is kept on GitHub with every version. Publishing sends only what changed, and anything that can read from GitHub, your own server for example, can pick up those changes. GitHub can also serve it as a web page.",
  "C5": "Cloudflare — For large tours. The big scene files go to Cloudflare's storage and the tour to a Cloudflare web address. Studio sets both up and keeps them in step.",
  "C6": "Coming later",
  "C7": "Up to date · {date} / Changes not sent / Changes not written / Needs attention",
  "C8": "Each place keeps its own setup. Publishing to one does not change the others.",
  "C9": "Publishing with {destination} · Change",
  "C10": "Already published from another computer? Connect this project to it.",
  "C11": "This project is a copy of one that publishes to {place}. Publishing from here would replace that tour. · Publish somewhere new · Keep publishing there",
  "L1": "Folder · Change…",
  "L2": "That folder has other files in it. Choose an empty folder, or the folder this tour was published to before. / The folder can't be inside the project folder, or the other way round. Choose a different place. / Studio can't write to that folder.",
  "L3": "This folder is tracked by Git. Studio will save a version in it each time you publish, and you can put an earlier one back.",
  "L4": "This folder is part of a larger folder tracked by Git. Studio will update the files here and leave saving versions to you.",
  "L5": "This folder is tracked by Git, but Git is not installed on this computer, so Studio will only update the files.",
  "L6": "Also download the {n} scene files this tour loads from the internet, so the folder works offline (about {size} more)",
  "L7": "Publish · About {size}",
  "L8": "The folder gets the whole tour and Launch Tour.exe, which runs it on a Windows PC without internet.",
  "L9": "Checking the tour · Building the website · Writing the folder",
  "L10": "Stopping is safe. Studio finishes or undoes the file it is writing.",
  "L11": "The folder is up to date",
  "L12": "Written {when}. It has the same tour you have here.",
  "L13": "{folder} · Open folder",
  "L14": "To view the tour on a Windows PC without internet, run Launch Tour.exe in the folder.",
  "L15": "You have changes that are not in the folder",
  "L16": "The folder has the version from {date}.",
  "L17": "Studio can't find the folder",
  "L18": "It was at {folder}.",
  "L19": "Write it again there · I moved it. Find it… · Use a different folder…",
  "L20": "Its earlier versions were kept only in that folder. If it is gone, they are gone with it.",
  "L21": "The folder was not finished — Some files were written before it stopped. Publish again to finish it.",
  "L22": "Published with: A folder on this computer · Folder (Open folder · Use a different folder…) · Versions: Kept in the folder by Git / Not kept. A folder tracked by Git keeps them. · Size: {size} · includes Launch Tour.exe",
  "L23": "\"{page}\" loads something from the internet ({file}), so the folder would not work offline. Bundle that file with the page, or untick the download box, then publish again.",
  "G1": "First, sign in to GitHub. Your browser opens for this; Studio never sees your password. · Sign in to GitHub · Then check the name and publish. About {size}.",
  "G2": "Enter this code on the GitHub page that just opened: · Copy code · Open the page again · Cancel · Waiting for you to finish in the browser…",
  "G3": "Signed in to GitHub as {account} · Use a different account",
  "G4": "Name on GitHub",
  "G5": "github.com/{place} is free. Studio will create it.",
  "G6": "github.com/{place} already holds a tour published from Studio: \"{title}\", last sent {date}. It is private / public. · Connect to that tour · or type a different name",
  "G7": "github.com/{place} already has something else. Choose another name.",
  "G8": "That name is your GitHub account's own page. Choose another name.",
  "G9": "Use letters, numbers, hyphens and full stops.",
  "G10": "Who can see it on GitHub",
  "G11": "Anyone · public. Anyone can see and download the tour's files.",
  "G12": "Only you and people you give access · private.",
  "G13": "GitHub also serves it as a web page",
  "G14": "Leave this off if you already have another way to serve the tour.",
  "G15": "Visitors open it at {web page address}",
  "G16": "The files stay private, but the web page is open to anyone with the link. GitHub offers a web page from private files on some plans only; Studio asks GitHub when you publish.",
  "G17": "Not available for this tour: GitHub serves web pages up to 1 GB, and this tour is {size}. / Not available: this GitHub account may not change the web page of {place}. / Not available: {place} already serves a different website.",
  "G18": "Publish · About {size}",
  "G19": "The first publish sends everything. After that, only what changed.",
  "G20": "Checking the tour · Building the website · Sending to GitHub · {sent} of {total} · Checking GitHub has it · Waiting for GitHub to show the web page",
  "G21": "Sent to GitHub · {total}",
  "G22": "Stopping is safe. GitHub does not change until everything has been sent.",
  "G23": "On GitHub and up to date",
  "G24": "Sent {when}. GitHub has the same tour you have here.",
  "G25": "{repository address} · Copy address",
  "G26": "Open on GitHub ↗ · Private / Public. Your own server or another tool with GitHub access can read the tour at this address.",
  "G27": "{web page address} · Copy link — GitHub also serves it as a web page at this address.",
  "G28": "Open tour (web page on) · Nothing new to publish.",
  "G29": "You have changes that are not on GitHub",
  "G30": "GitHub has the version from {date}.",
  "G31": "Publish changes",
  "G32": "Studio can't check GitHub right now. Showing what it knew {when}.",
  "G33": "On GitHub. The web page is not showing it yet",
  "G34": "GitHub has the new version and normally updates the web page within a minute or two. Studio keeps checking.",
  "G35": "On GitHub, but GitHub will not serve it as a web page",
  "G36": "GitHub does not offer a web page from private files on this account's plan. The tour is on GitHub and still private. Nothing is public.",
  "G37": "GitHub says: {message}",
  "G38": "Keep it private, without a web page · Make it public and serve the web page…",
  "G39": "Make it public on GitHub? — Anyone will be able to open the tour at {web page address} and download its files from GitHub, including earlier versions. — Make it public and serve the web page · Cancel",
  "G40": "On GitHub, but GitHub could not build the web page — {GitHub's message} — Publish again · Turn the web page off",
  "G41": "Have GitHub serve it as a web page? — Visitors will be able to open the tour at {web page address} (private: The files on GitHub are private. The web page would still be open to anyone with the link, and GitHub offers this on some plans only; Studio asks GitHub now.) — Turn the web page on · Cancel",
  "G42": "Stop GitHub serving it as a web page? — {web page address} will stop working. The tour stays on GitHub with every version. — Turn the web page off · Cancel",
  "G43": "Published with: GitHub · {place} ↗ — GitHub account: {account} · Sign out — Who can see it on GitHub: Only you and people you give access (private) / Anyone (public) · Change on GitHub ↗ — Web page: Off · Have GitHub serve it as a web page… / GitHub serves it at {address} · Turn off… — Website folder on this computer · Open folder · Move… — Size: {size} (web page on: of 1 GB that GitHub serves as a web page)",
  "G44": "Repository: {https address} · {git@ address} — Branch — Version ID — Git (Choose another…) — Hosted files are copied into the tour (Stop copying)",
  "G45": "Stop publishing to GitHub from this project? — The tour stays on GitHub, and the website folder stays on this computer. Studio just forgets the link. You can connect again later. — Stop publishing · Cancel — To remove the tour from GitHub, delete it there: {place} ↗",
  "V1": "Earlier versions ({count})",
  "V2": "{date} — Project version \"{name}\" / Edits not saved as a project version / Changes made outside Studio / Put back from {date}",
  "V3": "Newest",
  "V4": "Put back",
  "V5": "Putting a version back does not change your project. Nothing is deleted from this list.",
  "V6": "Put the version from {date} back? — GitHub's newest version will be the tour as it was on {date}. Your project is not changed, and today's version stays in this list. — Put it back · Cancel",
  "V7": "Put the version from {date} back? — The folder will hold the tour as it was on {date}. Your project is not changed, and today's version stays in this list. — Put it back · Cancel",
  "V8": "An earlier version is on GitHub / An earlier version is in the folder",
  "V9": "The newest version on GitHub is now the one from {date}. Your project has newer changes.",
  "V10": "Publish my project",
  "V11": "To make your project match what is on GitHub, restore it from Tools → Tour history.",
  "V12": "Nothing had changed, so no new version was made.",
  "M1": "Studio can't find this tour's website folder",
  "M2": "It was at {folder}. GitHub is not affected.",
  "M3": "Download it again · I moved it. Find it…",
  "M4": "Download it again gets the tour and its earlier versions from GitHub (about {size}) and puts them at {folder}. Use a different place…",
  "M7": "Found it",
  "M8": "This is the website folder for \"{title}\", last published {date}.",
  "M9": "New place · Earlier versions: {count}, all present",
  "M10": "Use this folder · Back",
  "M11": "Studio can't open that folder. / The website folder can't be inside the project folder, or the other way round. Choose a different place. / That folder has other files in it. Choose the folder Studio made for this tour, or an empty folder. / That folder is the website for a different tour (\"{title}\"). / That folder is inside another folder that Git already tracks. Choose a different place. / That folder is a linked Git worktree, which Studio can't publish into. Choose a different place.",
  "M12": "On GitHub, but not set up on this computer",
  "M13": "This tour was published from another computer. To publish from here, Studio signs in to GitHub and makes a website folder on this computer.",
  "M14": "Set up this computer · Publish somewhere else…",
  "M15": "The folder will be {folder} (about {size}, earlier versions included). Use a different place… Nothing on GitHub changes until you publish.",
  "M16": "Getting the published tour…",
  "M17": "This only downloads. Nothing on GitHub changes.",
  "M18": "Signed in as {account} · Found \"{title}\" on GitHub · Downloading · {done} of {total} · Checking the folder",
  "M19": "Connect to a tour that is already on GitHub",
  "M20": "Use this when the tour was published before, from another computer or another copy of the project.",
  "M21": "Address on GitHub · Find it",
  "M22": "Paste the repository's address, or the web page's address if GitHub serves one.",
  "M23": "That is not an address on GitHub. Paste the repository's address.",
  "M24": "Studio did not find a tour published from Studio at that address, or this account can't open it.",
  "M25": "Found \"{title}\"",
  "M26": "It matches this project.",
  "M27": "On GitHub: {place} · private / public · Last published · Earlier versions · Web page: Off / {address} · Website folder (Change…)",
  "M28": "Connect · Back",
  "M29": "Connecting downloads the published tour (about {size}). Nothing on GitHub changes until you publish.",
  "M30": "This is a different tour. If you connect, publishing from this project will replace it. Its versions are kept.",
  "M31": "Back · Connect anyway",
  "M32": "The tour on GitHub was updated from somewhere else",
  "M33": "A newer version was sent on {date}, not from this computer. Your project here does not include those changes.",
  "M34": "Publish my version… · Leave it as it is",
  "M35": "To carry on from the other version, open the project on the computer it was published from.",
  "M36": "Publish your version over the one from {date}?",
  "M37": "This project's tour becomes the newest version on GitHub. The version from {date} is kept in Earlier versions and can be put back.",
  "M38": "Publish my version · Cancel",
  "M39": "Sign in to GitHub to publish",
  "M40": "Last published from here on {date}. Studio can't check GitHub until you sign in.",
  "M41": "Move the website folder",
  "M42": "Studio copies the folder with its earlier versions, checks the copy, then uses the new place.",
  "M43": "From · To (Choose…) · Space needed: {size} · {free} free on {drive}",
  "M44": "The new place is empty and is not inside the project folder.",
  "M45": "The new place has files in it. Choose an empty folder. / There is not enough room on {drive}. / (M11 lines 2 and 5)",
  "M46": "Move · Cancel",
  "M47": "The old folder is left where it is. You can delete it yourself afterwards.",
  "M48": "The website folder is now at {new}. The old folder is still at {old}. Show old folder",
  "M49": "The move did not finish, so Studio is still using {old}. Nothing was lost.",
  "D1": "Details",
  "D2": "Scene files: Included with the tour · Host them somewhere else… / Loaded from {address} · Change…",
  "D3": "Publish somewhere else…",
  "D4": "Technical details",
  "D5": "Host the scene files somewhere else",
  "D6": "For large tours. Upload the scene files to your own storage, then tell Studio where they are. The rest of the tour still goes where you publish it.",
  "D7": "Web address of the folder that holds the scene files",
  "D8": "Studio found all {count} scene files there. They will not be sent with the tour (saves {size}).",
  "D9": "Studio could not find {count} of {total} scene files there: {names}. Check the address, or upload them first.",
  "D10": "The address must start with https://",
  "D11": "Collision files or one scene somewhere different",
  "D12": "Web address of the folder that holds the collision files · {scene} · web address of this scene's file",
  "D13": "Done · Put them back with the tour",
  "H1": "TOUR HISTORY · Saved versions of this project",
  "H2": "Name for this version · What changed? · Save version · Compare · Restore…",
  "H3": "Online backup of the project — Keeps the editable project and its saved versions on GitHub, separately from the published tour. Backed up {date} to {place} ↗ · Back up now",
  "H4": "Name on versions · History: On · Turn off…",
  "K1": "First, sign in to Cloudflare. Your browser opens for this; Studio never sees your password.",
  "K2": "Name in the web address — Your link will be {address}",
  "K3": "Studio will put the {n} scene files and their collision files ({size}) in Cloudflare's storage, and the rest of the tour ({size}) at the web address. Cloudflare may charge for storage and use beyond its free allowance.",
  "K4": "Checking the tour · Building the website · Sending scene files to Cloudflare's storage · Sending the tour · Checking the live tour",
  "K5": "Online and up to date — Published {when}. Cloudflare is showing the same tour you have here. — {address} · Copy link · Open tour",
  "K6": "Published with: Cloudflare · {name} — Scene files: In Cloudflare's storage · {size} · this version and the {n} before it — The tour: {size} at {address} — Website folder on this computer",
  "gitMissingLinks": "Already installed somewhere unusual? Choose git.exe… · A folder on this computer needs nothing installed. Choose that instead",
  "problemDetails": "What went wrong"
} as const;

export const publishProblems = {
  "upload-interrupted": {
    "headline": "The upload did not finish",
    "sentence": "{sent} of {total} were sent before the connection dropped. {place unchanged}",
    "buttons": [
      "Continue upload",
      "Not now"
    ]
  },
  "upload-stopped": {
    "headline": "The upload was stopped",
    "sentence": "{sent} of {total} were sent. {place unchanged}",
    "buttons": [
      "Continue upload",
      "Not now"
    ]
  },
  "files-missing": {
    "headline": "{count} files this tour needs are missing",
    "sentence": "Nothing was published. Put the files back, or choose them again in the scene, then try again.",
    "buttons": [
      "Check again"
    ]
  },
  "file-too-large": {
    "headline": "One file is too large for GitHub",
    "sentence": "GitHub accepts files up to 100 MB. Nothing was sent. (The files, scene name first, with sizes)",
    "buttons": [
      "Host the scene files somewhere else…",
      "Publish somewhere else…"
    ]
  },
  "web-page-behind": {
    "headline": "On GitHub. The web page is not showing it yet",
    "sentence": "GitHub has the new version and normally updates the web page within a minute or two. Studio keeps checking.",
    "buttons": [
      "Check again",
      "Open tour"
    ]
  },
  "service-says": {
    "headline": "",
    "sentence": "GitHub says: {message}",
    "buttons": []
  },
  "web-page-refused": {
    "headline": "On GitHub, but GitHub will not serve it as a web page",
    "sentence": "GitHub does not offer a web page from private files on this account's plan. The tour is on GitHub and still private. Nothing is public.",
    "buttons": [
      "Keep it private, without a web page",
      "Make it public and serve the web page…"
    ]
  },
  "web-page-failed": {
    "headline": "On GitHub, but GitHub could not build the web page",
    "sentence": "GitHub has the new version, but reported a problem building the web page, which still shows the version from {date}.",
    "buttons": [
      "Publish again",
      "Turn the web page off"
    ]
  },
  "no-permission": {
    "headline": "This GitHub account can't change the tour",
    "sentence": "{account} is not allowed to open or upload to {place}. Sign in with the account that owns it, or ask its owner to add you.",
    "buttons": [
      "Sign in with a different account",
      "Publish somewhere else…"
    ]
  },
  "place-gone": {
    "headline": "Studio can't find the tour on GitHub any more",
    "sentence": "{place} was deleted or renamed, or this account can no longer open it.",
    "buttons": [
      "Connect to it at its new address",
      "Publish somewhere else…"
    ]
  },
  "folder-changed": {
    "headline": "The website folder was changed outside Studio",
    "sentence": "Publishing replaces the changed files. Studio first keeps them as an earlier version, so you can get them back.",
    "buttons": [
      "Keep a copy and publish",
      "Open website folder",
      "Cancel"
    ]
  },
  "file-in-the-way": {
    "headline": "A file is in the way",
    "sentence": "The website folder has a file Studio did not put there, in a spot the tour needs: {file}. Move or rename it, then publish again.",
    "buttons": [
      "Open website folder",
      "Try again"
    ]
  },
  "folder-moved-during": {
    "headline": "The website folder changed while Studio was publishing",
    "sentence": "Nothing was uploaded. Publish again.",
    "buttons": [
      "Publish again"
    ]
  },
  "looks-private": {
    "headline": "Studio stopped before uploading",
    "sentence": "{file} looks like it contains a password or key. Nothing was uploaded. Take it out of the tour, then publish again.",
    "buttons": [
      "Check again"
    ]
  },
  "private-in-history": {
    "headline": "Studio stopped before uploading",
    "sentence": "These files are private and are in the website folder's earlier versions: {files}. Nothing was uploaded. Removing them needs a separate tool; see Technical details.",
    "buttons": [
      "Open website folder"
    ]
  },
  "no-space": {
    "headline": "Not enough free space",
    "sentence": "There is not enough free space on {drive} to build the website (about {size} needed).",
    "buttons": [
      "Move the website folder…",
      "Try again"
    ]
  },
  "git-missing": {
    "headline": "Publishing to GitHub needs Git for Windows",
    "sentence": "A free tool Studio uses to send tours to GitHub and keep earlier versions. Install it with the default choices, then come back here.",
    "buttons": [
      "Get Git for Windows ↗",
      "Check again"
    ]
  },
  "git-old": {
    "headline": "Git on this computer is too old",
    "sentence": "Studio needs Git 2.30 or newer. Install the current Git for Windows, then come back here.",
    "buttons": [
      "Get Git for Windows ↗",
      "Check again"
    ]
  },
  "no-github-support": {
    "headline": "This copy of Studio can't sign in to GitHub",
    "sentence": "It was built without the GitHub sign-in tool. Install Studio from its release page.",
    "buttons": []
  },
  "no-answer": {
    "headline": "GitHub did not answer",
    "sentence": "Check your internet connection, then try again. GitHub has not changed.",
    "buttons": [
      "Try again"
    ]
  },
  "took-too-long": {
    "headline": "That took too long and was stopped",
    "sentence": "Nothing was changed. Try again.",
    "buttons": [
      "Try again"
    ]
  },
  "sign-in-cancelled": {
    "headline": "",
    "sentence": "Sign-in was cancelled.",
    "buttons": []
  },
  "sign-in-failed": {
    "headline": "",
    "sentence": "Sign-in did not finish. Try again.",
    "buttons": []
  },
  "unexpected": {
    "headline": "Something went wrong",
    "sentence": "Studio did not expect this. {place unchanged}",
    "buttons": [
      "Try again"
    ]
  }
} as const;

// Cloudflare's wording for problem codes (specs/publishing/cloudflare/README.md section 6.2: K15,
// K16, K24, K29, K32 to K37). Where a code is shared with GitHub (`no-permission`, `place-gone`,
// `file-too-large`, `no-answer`, `service-says`) this replaces publishProblems' text for a
// Cloudflare publish. `too-many-files-any-plan` is K34, shown for `too-many-files` when its values
// carry plan: 'any'. `different-tour`, `file-too-large`, `no-answer` and `service-says` have no K
// row: their text follows the main design's M30, the GitHub row and the existing wording.
export const cloudflareProblems = {
  "sign-in-needed": {
    "headline": "Connect to Cloudflare to publish",
    "sentence": "Last published from here on {date}. Studio can't check Cloudflare until you connect.",
    "buttons": [
      "Connect to Cloudflare"
    ]
  },
  "account-address-needed": {
    "headline": "Name for your Cloudflare addresses",
    "sentence": "Every tour from this account will be at https://tour-name.{this name}.workers.dev. It is public, and you choose it once.",
    "buttons": []
  },
  "holds-something-else": {
    "headline": "",
    "sentence": "That name is already used for something else in this Cloudflare account. Choose another name.",
    "buttons": []
  },
  "not-allowed": {
    "headline": "",
    "sentence": "Use small letters, numbers and hyphens, 63 at most.",
    "buttons": []
  },
  "different-tour": {
    "headline": "That name already holds a different tour",
    "sentence": "{name} holds another tour published from Studio. If you publish there, this tour replaces it online. Its earlier versions are kept.",
    "buttons": [
      "Choose another name",
      "Replace it"
    ]
  },
  "no-permission": {
    "headline": "This Cloudflare token can't change the tour",
    "sentence": "It is not allowed to {publish websites / use storage}. Create a new token; the Cloudflare page has the right permissions chosen.",
    "buttons": [
      "Connect again",
      "Publish somewhere else…"
    ]
  },
  "too-many-files": {
    "headline": "This tour has too many files for Cloudflare's free plan",
    "sentence": "It has {count} files. Cloudflare's free plan takes 20,000; its paid plan ($5 a month) takes 100,000. Nothing was sent.",
    "buttons": [
      "See Cloudflare's plans ↗",
      "Check again",
      "Publish somewhere else…"
    ]
  },
  "too-many-files-any-plan": {
    "headline": "This tour has too many files for Cloudflare",
    "sentence": "It has {count} files; Cloudflare takes 100,000. Nothing was sent.",
    "buttons": [
      "Publish somewhere else…"
    ]
  },
  "too-many-workers": {
    "headline": "This Cloudflare account has no room for another tour",
    "sentence": "It already has {count} Workers, and Cloudflare's {plan} plan allows {limit}. Studio tours use {mine} of them. Nothing was sent.",
    "buttons": [
      "Your tours on Cloudflare…",
      "See Cloudflare's plans ↗",
      "Publish somewhere else…"
    ]
  },
  "rate-limited": {
    "headline": "Cloudflare asked Studio to wait",
    "sentence": "Cloudflare limits how fast files can be sent. {sent} of {total} were sent. The tour online has not changed. Studio continues by itself at {time}.",
    "buttons": [
      "Continue now",
      "Not now"
    ]
  },
  "place-gone": {
    "headline": "Studio can't find the tour on Cloudflare any more",
    "sentence": "{name} was deleted in Cloudflare, or this token can no longer see it.",
    "buttons": [
      "Publish it again as new",
      "Publish somewhere else…"
    ]
  },
  "not-showing": {
    "headline": "Sent, but the live tour is not showing it",
    "sentence": "Cloudflare accepted the new version, but {address} still shows the one from {date}.",
    "buttons": [
      "Check again",
      "Open tour"
    ]
  },
  // K31. `where` is the row's last part, the dashboard path; "R2" appears only here, in brackets,
  // where the author has to find it in Cloudflare's menu (README 6).
  "storage-off": {
    "headline": "Cloudflare's storage is not switched on for this account",
    "sentence": "{n} files in this tour are larger than 25 MB and have to go into Cloudflare's storage (R2). It has a free allowance, but Cloudflare asks you to switch it on once. Nothing was sent.",
    "buttons": [
      "Switch on storage in Cloudflare ↗",
      "Check again"
    ],
    "where": "In Cloudflare: Storage & databases → R2 → Overview, then follow the steps there."
  },
  // No K row in the design for these two (plan CF6); plain placeholders until CF13 words them.
  "storage-holds-something-else": {
    "headline": "",
    "sentence": "Cloudflare's storage already holds something under this tour's name that Studio did not put there. Studio changes nothing there. Choose another name.",
    "buttons": []
  },
  "storage-keys-refused": {
    "headline": "Cloudflare's storage did not accept this token",
    "sentence": "Studio could not send the large files with this token. Create a new token; the Cloudflare page has the right permissions chosen.",
    "buttons": [
      "Connect again",
      "Publish somewhere else…"
    ]
  },
  "file-too-large": {
    "headline": "One file is too large for Cloudflare",
    "sentence": "Cloudflare takes files up to 25 MB at the web address. Nothing was sent. (The files, scene name first, with sizes)",
    "buttons": [
      "Host the scene files somewhere else…",
      "Publish somewhere else…"
    ]
  },
  "no-answer": {
    "headline": "Cloudflare did not answer",
    "sentence": "Check your internet connection, then try again. Cloudflare has not changed.",
    "buttons": [
      "Try again"
    ]
  },
  "service-says": {
    "headline": "",
    "sentence": "Cloudflare says: {message}",
    "buttons": []
  }
} as const;

export type CloudflareProblemCode = keyof typeof cloudflareProblems;
export function cloudflareProblem(code: string, values: Readonly<Record<string, unknown>> = {}) {
  const key = code === 'too-many-files' && values.plan === 'any' ? 'too-many-files-any-plan' : code;
  return Object.hasOwn(cloudflareProblems, key) ? cloudflareProblems[key as CloudflareProblemCode]
    : Object.hasOwn(publishProblems, code) ? publishProblems[code as keyof typeof publishProblems] : publishProblems.unexpected;
}

export function fill(text: string, values: Readonly<Record<string, string | number | null | undefined>>): string {
  return text.replace(/\{([^{}]+)\}/g, (placeholder, name: string) => {
    if (!Object.hasOwn(values, name)) return placeholder;
    return String(values[name] ?? '');
  });
}

const timeFormat = new Intl.DateTimeFormat('en-GB', {hour: '2-digit', minute: '2-digit', hourCycle: 'h23'});
const dateFormat = new Intl.DateTimeFormat('en-GB', {day: 'numeric', month: 'short', year: 'numeric'});
export function formatPublishDate(value: string | Date, now = new Date()): string {
  const date = new Date(value);
  if (Number.isNaN(+date)) return '';
  const day = dateFormat.format(date);
  const time = timeFormat.format(date);
  return day === dateFormat.format(now) ? 'today at ' + time : day + ', ' + time;
}

const sizeFormat = new Intl.NumberFormat('en-GB', {maximumFractionDigits: 1, useGrouping: false});
export function formatPublishSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return '';
  return bytes >= 1e9 ? sizeFormat.format(bytes / 1e9) + ' GB' : sizeFormat.format(bytes / 1e6) + ' MB';
}
