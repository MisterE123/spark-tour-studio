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
  "L2": "That folder has other files in it. Choose an empty folder, or the folder this tour was published to before. / The folder can't be inside the project folder, or the other way round. Choose a different place. / Studio can't write to that folder. / That folder holds an unfinished publish that this project did not start. Choose an empty folder, or the folder this tour was published to before. / That folder holds a tour website this project did not publish. Choose an empty folder, or the folder this tour was published to before.",
  "L3": "This folder is tracked by Git. Studio will save a version in it each time you publish, and you can put an earlier one back.",
  "L4": "This folder is part of a larger folder tracked by Git. Studio will update the files here and leave saving versions to you.",
  "L5": "This folder is tracked by Git, but Git is not installed on this computer, so Studio will only update the files.",
  "L6": "Also download the {n} scene files this tour loads from the internet, so the folder works offline (about {size} more) / Also download the scene file this tour loads from the internet, so the folder works offline (about {size} more)",
  "L7": "Publish · About {size}",
  "L8": "The folder gets the whole tour and Launch Tour.exe, which runs it on a Windows PC without internet.",
  "L9": "Checking the tour · Building the website · Writing the folder · Checking the folder · {done} of {total} files / {done} of 1 file · {sent} of {total}",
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
  "G42": "Stop GitHub serving it as a web page? — {web page address} stops working once GitHub has taken it down, usually within a few minutes; until then it may still show the tour. The tour stays on GitHub with every version. — Turn the web page off · Cancel",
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
  "V13": "Wait until publishing has finished.",
  "M1": "Studio can't find this tour's website folder",
  "M2": "It was at {folder}. GitHub is not affected.",
  "M3": "Download it again · I moved it. Find it…",
  "M4": "Download it again gets the tour and its earlier versions from GitHub (about {size}) and puts them at {folder}. Use a different place…",
  "M7": "Found it",
  "M8": "This is the website folder for \"{title}\", last published {date}.",
  "M9": "New place · Earlier versions: {count}, all present",
  "M10": "Use this folder · Back",
  "M11": "Studio can't open that folder. / The website folder can't be inside the project folder, or the other way round. Choose a different place. / That folder has other files in it. Choose an empty folder, or the folder this tour was published to before. / That folder is the website for a different tour (\"{title}\"). / That folder is inside another folder that Git already tracks. Choose a different place. / That folder is a linked Git worktree, which Studio can't publish into. Choose a different place. / That folder is empty. Choose the folder this tour was published to before.",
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
  "M30": "This project (\"{project}\") is a different tour from \"{title}\". Studio puts \"{title}\" in a new project folder next to this one and opens it there. Connecting this project instead makes publishing from it replace \"{title}\" on GitHub; its versions are kept.",
  "M31": "Open the downloaded tour · Connect this project anyway · Back",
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
  "M50": "This project is empty. Studio puts \"{title}\" in this project's folder and opens it here.",
  "M51": "Download and open · Back",
  "M52": "Studio downloaded \"{title}\" from GitHub and opened it. The project is at {folder}. Its website folder is at {website}.",
  "M53": "The tour on GitHub was changed outside Studio",
  "M54": "{files} changed on GitHub, not through Studio. Publishing from here puts this project's tour back over them; files that are not part of the tour stay. The changed version is kept in Earlier versions.",
  "M55": "{files} and {count} more",
  "M56": "Nothing is published at {place} yet. Publish the tour there from its project first.",
  "M57": "{place} has something else in it, not a tour published from Studio.",
  "D1": "Details",
  "D2": "Scene files: Included with the tour · Host them somewhere else… / Loaded from {address} · Change…",
  "D3": "Publish somewhere else…",
  "D4": "Technical details",
  "D5": "Host the scene files somewhere else",
  "D6": "For large tours. Upload the scene files to your own storage, then tell Studio where they are. The rest of the tour still goes where you publish it.",
  "D7": "Web address of the folder that holds the scene files",
  "D8": "Studio found all {count} scene files there. They will not be sent with the tour (saves {size}). / Studio found the scene file there. It will not be sent with the tour (saves {size}).",
  "D9": "Studio could not find {count} of {total} scene files there: {names}. Check the address, or upload them first. / Studio could not find 1 of {total} scene files there: {names}. Check the address, or upload it first. / Studio could not find the scene file there: {names}. Check the address, or upload it first.",
  "D10": "The address must start with https://",
  "D11": "Collision files or one scene somewhere different",
  "D12": "Web address of the folder that holds the collision files · {scene} · web address of this scene's file",
  "D13": "Done · Put them back with the tour",
  "D14": "{found} of {total} scenes are there. They will load from that address and are not sent with the tour (saves {size}). The other scenes are still sent with the tour. / 1 of {total} scenes is there. It will load from that address and is not sent with the tour (saves {size}). / The other scene is still sent with the tour.",
  "D15": "The scene files are in the project folder, in its imports folder. Upload that folder as it is into the folder at the address, so every file keeps its place.",
  "D16": "{n} of {total} scenes load from where you host them and are not sent with the tour. / 1 of {total} scenes loads from where you host it and is not sent with the tour. / The scene loads from where you host it and is not sent with the tour.",
  "D17": "{n} of {total} scenes set to load from where you host them are still sent with the tour, because Studio has not found their files there. Check them in Scene files. / 1 of {total} scenes is set to load from where you host it, but is still sent with the tour, because Studio has not found its files there. Check it in Scene files. / The scene set to load from where you host it is still sent with the tour, because Studio has not found its files there. Check it in Scene files.",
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
  "problemDetails": "What went wrong",
  "W1": "Some scenes are not ready for visitors",
  "W2": "You can publish anyway. Your settings stay as they are, and the published tour leaves out what cannot be shown.",
  "W3": "Publish anyway · Back",
  "W4": "Show scene",
  "W5": "Checking this tour and where it is published. A large tour can take a minute.",
  "W6": "Checking the Cloudflare connection.",
  "W7": "Getting ready to publish",
  "W8": "Checking the tour and the place it goes to. Nothing has been sent yet.",
  "W9": "Last sent {when} — Checking what {destination} has now. / Studio could not check {destination} just now. — Try again",
  "W10": "Earlier version put back {when}",
  "W11": "Studio has no note of which version this project last sent, so it cannot compare it with what {destination} has now. Publishing again lets it check from then on. / {destination} has no version of this tour online. Publishing puts this project's tour there.",
  "W12": "Stop is not available now: the folder may already have the new version. / Stop is not available now: GitHub may already have the new version. / Stop is not available now: Cloudflare may already be showing the new version.",
  "W13": "The files are already on GitHub. Stopping only stops waiting for the web page.",
  "W14": "Studio could not prepare that move. Nothing was moved. / Studio could not save that choice. No publication was changed."
} as const;

export const publishProblems = {
  "upload-interrupted": {
    "headline": "The upload did not finish",
    "sentence": "{sent} of {total} were sent before the connection dropped. {place unchanged} / {sent} of {total} was sent before the connection dropped. {place unchanged}",
    "buttons": [
      "Continue upload",
      "Not now"
    ]
  },
  "upload-stopped": {
    "headline": "The upload was stopped",
    "sentence": "{sent} of {total} were sent. {place unchanged} / {sent} of {total} was sent. {place unchanged}",
    "buttons": [
      "Continue upload",
      "Not now"
    ]
  },
  "files-missing": {
    "headline": "{count} files this tour needs are missing / 1 file this tour needs is missing",
    "sentence": "Nothing was published. Put the files back, or choose them again in the scene, then try again. / Nothing was published. Put the file back, or choose it again in the scene, then try again.",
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
  "published-missing": {
    "headline": "The tour is no longer on GitHub",
    "sentence": "{place} is still there, but the tour Studio sent is not in it. It may have been deleted on GitHub. Publishing puts this project's tour there again.",
    "buttons": [
      "Publish my project",
      "Check again"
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
  "website-inside-git": {
    "headline": "The project folder is inside a folder Git already tracks",
    "sentence": "Studio puts the website folder next to the project folder, and that place is inside {folder}, which Git already tracks. Nothing was created on GitHub. Move the project folder out of {folder}, then try again.",
    "buttons": [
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
  "sign-in-needed": {
    "headline": "Sign in to GitHub to publish",
    "sentence": "Studio is not signed in to GitHub on this computer. Your browser opens for this; Studio never sees your password.",
    "buttons": [
      "Sign in to GitHub"
    ]
  },
  "sign-in-permission": {
    "headline": "Signed in as {account}, but without permission to publish",
    "sentence": "This sign-in does not let Studio change files on GitHub. It needs the \"{permission}\" permission. Sign in again and allow it when GitHub asks.",
    "buttons": [
      "Sign in again",
      "Publish somewhere else…"
    ]
  },
  "sign-in-other-host": {
    "headline": "Signed in to {host}, not to github.com",
    "sentence": "Studio publishes to github.com. Sign in to github.com; the sign-in to {host} stays as it is.",
    "buttons": [
      "Sign in to github.com"
    ]
  },
  "sign-in-unreachable": {
    "headline": "Studio can't reach GitHub",
    "sentence": "Studio could not check the GitHub sign-in. Check your internet connection, then check again. Nothing has changed.",
    "buttons": [
      "Check again"
    ]
  },
  "sign-in-check-failed": {
    "headline": "Studio could not check the GitHub sign-in",
    "sentence": "The GitHub sign-in tool gave an answer Studio did not expect. Its own message is in Technical details.",
    "buttons": [
      "Check again",
      "Sign in again"
    ]
  },
  "published-by-earlier": {
    "headline": "Published by an earlier version of Studio",
    "sentence": "{place} was published by an earlier version of Studio, and this version can't connect to it. Open the tour's project, publish it again from there, then connect to it here.",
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
  // `different-tour` when it comes from Cloudflare's storage (values {bucket, name}): the large files of another
  // Studio tour of the same name are there; the tour's own address may hold nothing.
  "different-tour-storage": {
    "headline": "That name already holds another tour's large files",
    "sentence": "Cloudflare's storage for {name} holds the large files of another tour published from Studio. If you publish there, this tour takes that storage over, and the other tour's large files there may be removed once no version uses them.",
    "buttons": [
      "Choose another name",
      "Replace it"
    ]
  },
  // `holds-something-else` with `replaced: true` (no K row; plan CF6 safety): something appeared under the name
  // between Studio's last check and the create, and Cloudflare may have replaced it. The address was not switched on.
  "holds-something-else-replaced": {
    "headline": "Something appeared under this name while Studio was publishing",
    "sentence": "Something named {name} appeared in this Cloudflare account while Studio was creating the tour there, and Cloudflare may have replaced it with this tour. That cannot be undone. Studio did not switch the address on. Check {name} in Cloudflare before you publish again.",
    "buttons": [
      "Open in Cloudflare ↗",
      "Choose another name"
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
    "sentence": "Cloudflare limits how fast files can be sent. {sent} of {total} were sent. The tour online has not changed. Studio continues by itself at {time}. / Cloudflare limits how fast files can be sent. {sent} of {total} was sent. The tour online has not changed. Studio continues by itself at {time}.",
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
    "sentence": "{n} files in this tour are larger than 25 MB and have to go into Cloudflare's storage (R2). It has a free allowance, but Cloudflare asks you to switch it on once. Nothing was sent. / 1 file in this tour is larger than 25 MB and has to go into Cloudflare's storage (R2). It has a free allowance, but Cloudflare asks you to switch it on once. Nothing was sent.",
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
// The wording key of a Cloudflare problem: some codes have a variant chosen by their values.
export function cloudflareProblemKey(code: string, values: Readonly<Record<string, unknown>> = {}): string {
  if (code === 'too-many-files' && values.plan === 'any') return 'too-many-files-any-plan';
  if (code === 'holds-something-else' && values.replaced === true) return 'holds-something-else-replaced';
  if (code === 'different-tour' && typeof values.bucket === 'string' && values.bucket) return 'different-tour-storage';
  return code;
}
export function cloudflareProblem(code: string, values: Readonly<Record<string, unknown>> = {}) {
  const key = cloudflareProblemKey(code, values);
  return Object.hasOwn(cloudflareProblems, key) ? cloudflareProblems[key as CloudflareProblemCode]
    : Object.hasOwn(publishProblems, code) ? publishProblems[code as keyof typeof publishProblems] : publishProblems.unexpected;
}

// A sentence that reads differently for one, and for none, gives those forms after " / ", in that order:
// "{n} files are … / 1 file is … / No file is …". A " / " inside braces ({publish websites / use storage}) is not a form.
export function countForms(text: string): string[] {
  return text.split(/ \/ (?![^{]*\})/);
}
/** The form of `text` for `n`: the second for one, the third (if given) for none, else the first. */
export function byCount(text: string, n: number): string {
  const forms = countForms(text);
  return n === 1 && forms[1] !== undefined ? forms[1] : n === 0 && forms[2] !== undefined ? forms[2] : forms[0];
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
  if (bytes >= 1e9) return sizeFormat.format(bytes / 1e9) + ' GB';
  if (bytes >= 1e6) { const mb = sizeFormat.format(bytes / 1e6); return mb === '1000' ? '1 GB' : mb + ' MB'; }
  // Below 1 MB the number stays useful (issue #48: a small update said "0 MB of 0 MB"): KB, and bytes below 1 KB.
  if (bytes < 1e3) return Math.round(bytes) === 1 ? '1 byte' : Math.round(bytes) + ' bytes';
  const kb = Math.round(bytes / 1e3);
  return kb >= 1000 ? '1 MB' : kb + ' KB';
}


// Cloudflare's own wording (specs/publishing/cloudflare/README.md section 6.1 to 6.5: C5, K1 to K71),
// kept apart from publishWording, which follows the main design's table. tests/cloudflare-wording.test.mjs
// checks every entry against the README rows. The panel cuts its strings out of these entries
// (src/cloudflare-panel-text.ts); it never writes a sentence of its own.
export const cloudflareWording = {
  "C5": "Cloudflare — The tour gets a fast web address on Cloudflare's network, free for most tours. Studio sets it up, sends only what changed, and keeps every version.",
  "K1": "First, connect Studio to your Cloudflare account. Studio opens a Cloudflare page in your browser with the right permissions already chosen. Create the token there, copy it, and paste it here.",
  "K2": "Name in the web address — Your link will be {address}",
  "K3a": "Everything in this tour goes to the web address. Cloudflare's free plan covers that.",
  "K3b": "{n} files in this tour are larger than 25 MB ({size} in all), too large for the web address itself. Studio puts them in Cloudflare's storage and serves them from the same link. Cloudflare may charge for storage beyond its free allowance. / 1 file in this tour is larger than 25 MB ({size}), too large for the web address itself. Studio puts it in Cloudflare's storage and serves it from the same link. Cloudflare may charge for storage beyond its free allowance.",
  "K4": "Checking the tour · Building the website · Sending large files to Cloudflare's storage · {sent} of {total} · Sending to Cloudflare · {sent} of {total} · Putting it online · Checking the live tour",
  "K5": "Online and up to date — Published {when}. Cloudflare is showing the same tour you have here. — {address} · Copy link · Open tour",
  "K6": "Published with: Cloudflare · {name} ↗ — Cloudflare account: {account} · Disconnect — Address: {address} · Use your own address… / {own address} · Change… · Remove… — Size: {size} at the web address, {count} of {limit} files / and {size} in Cloudflare's storage, for this version and the {n} before it — Scene files (D2) — About this setup (K50) — Your tours on Cloudflare… · Publish somewhere else… · Stop publishing to Cloudflare…",
  "K7": "Open Cloudflare to create a token ↗",
  "K8": "Paste the token here",
  "K9": "Connect",
  "K10": "No Cloudflare account yet? Create one free ↗, then come back. The token is kept on this computer only, locked to your Windows account. It is never saved in the project.",
  "K11": "Cloudflare did not accept that token. Check that you copied all of it, or create a new one.",
  "K12": "This token is not allowed to {publish websites / use storage / see your account}. Create a new one with the button above; the Cloudflare page has the right permissions chosen.",
  "K13": "Which Cloudflare account?",
  "K14": "Connected to Cloudflare account {account} · Use a different account",
  "K15": "{address} is free. Studio will create it. / {address} already holds this tour: \"{title}\", last published {date}. · Connect to that tour · or type a different name / That name is already used for something else in this Cloudflare account. Choose another name. / Use small letters, numbers and hyphens, 63 at most.",
  "K16": "Name for your Cloudflare addresses — Every tour from this account will be at https://tour-name.{this name}.workers.dev. It is public, and you choose it once. / {name}.workers.dev is free. / That name is taken. Choose another.",
  "K17": "Anyone with the link can open the tour and download its files.",
  "K18": "Stopping is safe. The tour online does not change until everything has been sent.",
  "K19": "Cloudflare asked Studio to slow down. Continuing in {n} seconds. / Cloudflare asked Studio to slow down. Continuing in 1 second.",
  "K20": "Putting a version back does not change your project. Studio keeps the newest 10 versions.",
  "K21": "Online. Cloudflare is still switching to the new version — This normally takes less than a minute. Studio keeps checking.",
  "K22": "Put the version from {date} back? — The tour online will be the tour as it was on {date}. Nothing is uploaded. Your project is not changed, and today's version stays in this list. — Put it back · Cancel",
  "K23": "Online, but not connected on this computer — This tour was published from another computer. To publish from here, connect Studio to the same Cloudflare account. Nothing is downloaded. — Connect to Cloudflare · Publish somewhere else…",
  "K24": "Connect to Cloudflare to publish — Last published from here on {date}. Studio can't check Cloudflare until you connect. — Connect to Cloudflare",
  "K25": "Online. Your own address is not ready yet — Cloudflare is setting up {hostname}, which can take a few minutes. The tour already works at {address}. — Check again",
  "K26": "{domain} is not in this Cloudflare account. An address of your own has to belong to a domain that Cloudflare manages. Add the domain in Cloudflare ↗, or leave this empty and keep the link you have.",
  "K27": "{hostname} is already used for something else in Cloudflare. Choose a different address, or remove the other use in Cloudflare first.",
  "K28": "Use your own address — For example tour.example.com. The domain has to be managed by Cloudflare in this account. — Address — Use this address · Cancel",
  "K29": "This Cloudflare account has no room for another tour — It already has {count} Workers, and Cloudflare's {plan} plan allows {limit}. Studio tours use {mine} of them. Nothing was sent. — Your tours on Cloudflare… · See Cloudflare's plans ↗ · Publish somewhere else…",
  "K30": "Stop publishing to Cloudflare from this project? — The tour stays online. Studio just forgets the link. You can connect again later. — Stop publishing · Cancel — To take it off the internet, use Your tours on Cloudflare…",
  "K31": "Cloudflare's storage is not switched on for this account — {n} files in this tour are larger than 25 MB and have to go into Cloudflare's storage (R2). It has a free allowance, but Cloudflare asks you to switch it on once. Nothing was sent. / 1 file in this tour is larger than 25 MB and has to go into Cloudflare's storage (R2). It has a free allowance, but Cloudflare asks you to switch it on once. Nothing was sent. — Switch on storage in Cloudflare ↗ · Check again — In Cloudflare: Storage & databases → R2 → Overview, then follow the steps there.",
  "K32": "This Cloudflare token can't change the tour — It is not allowed to {publish websites / use storage}. Create a new token; the Cloudflare page has the right permissions chosen. — Connect again · Publish somewhere else…",
  "K33": "This tour has too many files for Cloudflare's free plan — It has {count} files. Cloudflare's free plan takes 20,000; its paid plan ($5 a month) takes 100,000. Nothing was sent. — See Cloudflare's plans ↗ · Check again · Publish somewhere else…",
  "K34": "This tour has too many files for Cloudflare — It has {count} files; Cloudflare takes 100,000. Nothing was sent. — Publish somewhere else…",
  "K35": "Cloudflare asked Studio to wait — Cloudflare limits how fast files can be sent. {sent} of {total} were sent. The tour online has not changed. Studio continues by itself at {time}. / Cloudflare limits how fast files can be sent. {sent} of {total} was sent. The tour online has not changed. Studio continues by itself at {time}. — Continue now · Not now",
  "K36": "Studio can't find the tour on Cloudflare any more — {name} was deleted in Cloudflare, or this token can no longer see it. — Publish it again as new · Publish somewhere else…",
  "K37": "Sent, but the live tour is not showing it — Cloudflare accepted the new version, but {address} still shows the one from {date}. — Check again · Open tour",
  "K38": "Disconnect from Cloudflare on this computer? — Studio forgets the token. Published tours stay online. To stop the token working anywhere, also delete it in Cloudflare ↗. — Disconnect · Cancel",
  "K39": "Connect to a tour that is already on Cloudflare — Use this when the tour was published before, from another computer or another copy of the project. — The tour's link · Find it",
  "K40": "Worker: {name} — Account ID — Version ID — Storage bucket — Open in Cloudflare ↗",
  "K41": "This tour: {size}, {files} files. / None is larger than 25 MB. / {n} files are larger than 25 MB ({size} in all). / 1 file is larger than 25 MB ({size}).",
  "K42": "Where should visitors open the tour? — At an address Cloudflare provides · Free, and it works at once. It looks like {example}. / At an address on a domain I already have on Cloudflare · Studio adds the address for you. / At an address on a domain kept somewhere else ·",
  "K43": "This tour has more files than Cloudflare's free plan takes — It has {files} files; the free plan takes 20,000 for each tour. — Use Cloudflare's paid plan · $5 a month for the whole account. Up to 100,000 files a tour. / Keep it free",
  "K44": "Your tour starts at an address Cloudflare provides. Cloudflare can only put a tour on your own domain when that domain is managed by Cloudflare. Compare other ways shows what that takes.",
  "K45": "On Cloudflare this tour cannot be free. You can publish it free to GitHub or to a folder, or remove scenes to bring it under 20,000 files.",
  "K46": "Recommended: {setup} — {why} — About ${cost} a month. / What you do in Cloudflare: {nothing / switch on storage once / choose the paid plan}. — Use this setup · Compare other ways",
  "K47": "In Cloudflare: Workers & Pages → Plans, then choose the paid plan and add a payment method. Then come back here and press Check again.",
  "K48": "Compare other ways — Where visitors open it · Speed · A month · What you do in Cloudflare — Served from the Cloudflare location nearest the visitor. / Read from one storage region on each visit. / Not faster; more room. — Why not put everything in Cloudflare's storage? — Choose",
  "K49": "{title} · This project — {address} · Copy · Open — {size} at the web address, {files} files · {size} in Cloudflare's storage — {n} earlier versions kept / 1 earlier version kept / No earlier versions kept · last published {date} — About ${cost} a month — Take down… · Delete earlier versions… · Delete completely… / Taken down · Put it back online",
  "K50": "Before Studio sets anything up — This is your own Cloudflare account. It is up to you to check that it is set up the way you want, what it makes public and what it costs. Studio is provided as is, without warranty, under the MIT License. — Read the licence — I understand · Cancel",
  "K51": "Your tours on Cloudflare — Account {account} — {n} of {limit} Workers used, {m} by tours from Studio · {size} of 10 GB free storage used · {k} tours need the paid plan / 1 tour needs the paid plan / No tour needs the paid plan — Estimated: about ${total} a month for what Studio published. — Based on what is stored and how many files each tour has. Cloudflare does not tell Studio about visits: visits to website files are free, and each fetch of a file over 25 MB counts as a request. Anything else on your account is not included. — See what Cloudflare charges ↗ · Stop paying… · Back",
  "K52": "Take \"{title}\" off the internet? — {address} stops working. The tour, its earlier versions and its files in storage stay on Cloudflare, so you can put it back online. Storage beyond the free 10 GB is still charged. — Take it down · Cancel",
  "K53": "Delete the {n} earlier versions of \"{title}\"? / Delete the earlier version of \"{title}\"? — The tour online stays as it is. You will no longer be able to put those versions back. {size} of files in storage that only they used are deleted. This can't be undone. / The tour online stays as it is. You will no longer be able to put that version back. {size} of files in storage that only it used are deleted. This can't be undone. — Delete earlier versions · Cancel",
  "K54": "Delete \"{title}\" from Cloudflare? — This deletes: the tour at {address}, its {n} earlier versions, and {size} of files in Cloudflare's storage. It can't be undone. Your project on this computer is not changed; publishing again makes a new copy. / This deletes: the tour at {address}, its earlier version, and {size} of files in Cloudflare's storage. It can't be undone. Your project on this computer is not changed; publishing again makes a new copy. — Type {name} to confirm — Delete completely · Cancel",
  "K55": "What costs money now — {lines} / What Studio can reduce — {ticked suggestions, each with what it saves} — Do these · Not now / What Studio published now fits Cloudflare's free plan. / Still over the free plan: {what}",
  "K56": "What only you can do in Cloudflare — Cancel the paid Workers plan: Billing → Subscriptions → Workers Paid → Cancel. It ends at the end of the billing period; the rest of the period is not refunded. — Domains you registered at Cloudflare renew every year: Domain Registration → Manage domains. — Storage has no monthly fee within the free allowance; there is nothing to cancel for it. — Open Cloudflare billing ↗ · I have done this",
  "K57": "Remove {hostname} from this tour? — Links to {hostname} stop working. The tour's link is {address} again. — Cloudflare keeps the certificate it made for {hostname} until you delete it: SSL/TLS → Edge Certificates. — Remove · Cancel",
  "K58": "{hostname} is now the tour's address. Studio could not remove {old hostname}, so it still leads to the tour too. You can remove it under Details.",
  "K59": "Adding {hostname} in Cloudflare… / Removing {hostname} in Cloudflare… / Checking {hostname}…",
  "K60": "{hostname} is removed from the tour too. Cloudflare keeps the certificate it made for it until you delete it: SSL/TLS → Edge Certificates.",
  "K61": "The tour is online again at {address}. Studio could not attach {hostname} again; you can add it under Details.",
  "K62": "Type an address like tour.example.com.",
  "K63": "Change the name…",
  "K64": "Change the name in the web address — Cloudflare cannot rename a site. Studio publishes this tour again under the new name, as a new site. — The old link, {old address}, stops working when the old site is removed. So does every link, QR code and bookmark to it. — {own address} moves to the new site and keeps working. / {own addresses} move to the new site and keep working. / Only an address on your own domain keeps working when the name changes. — Studio sends {size} of large files again, to new storage for the new name. — Publish under the new name · Cancel",
  "K65": "The old site is still online — {old address} still shows the tour. — Remove: the old site is deleted completely, with its earlier versions. Its link stops working. / Keep both: the old link keeps working. It counts as a second site; you can remove it later from Your tours on Cloudflare. — Remove the old site · Keep both for now",
  "K66": "Removing the old site in Cloudflare… / Moving your own addresses to the new site… / Keeping both…",
  "K67": "{hostname} is still on the old site at {old address}. Studio could not move it to the new site. — Move it now",
  "K68": "The old site was removed. / Studio did not remove {old address}: it no longer carries this tour's marks. Remove it in Cloudflare if you no longer need it. / Studio could not remove the old site. It is still online at {old address}. — Try again",
  "K69": "The name change is not finished — Studio has not finished publishing the tour at {new address}. It is still online at {old address}. — Publish under the new name · Check again · Remove the unfinished site",
  "K71": "This token is not allowed to add or remove this address. Cloudflare's own answer is under Technical details. If you change the token in Cloudflare or create a new one, connect again.",
  "K70": "{old address} stays online and is listed under Your tours on Cloudflare, where you can remove it."
} as const;

// Lines the Cloudflare design asks for without giving their exact words (README section, in brackets).
// Each is the plainest sentence that says what the README says; tests check they use plain words.
export const cloudflareLines = {
  // 15 item 2: the connect screen says what the token can reach.
  reach: 'The token can change every website and every storage bucket in this Cloudflare account, not only what Studio creates.',
  // 15 item 9: a token with no expiry is still accepted; the panel asks for the 7-day choice next time.
  noExpiry: 'This token never expires. To be safer, create a new one with 7 days under Token expiration, then connect again.',
  // 8: valid, but this computer cannot lock it away, so Studio did not keep it.
  encryptionUnavailable: 'Cloudflare accepted the token, but this computer cannot lock it away safely, so Studio did not keep it. Nothing was saved.',
  // 3.7: the token is for an account other than the one this tour was published to.
  wrongAccount: 'This token is for a different Cloudflare account from the one this tour was published to ({account}). Create the token in that account, or publish this tour as new.',
  // 5.4 rate limits, while connecting.
  connectWait: 'Cloudflare asked Studio to wait. Try again in a few minutes.',
  // K13, after choosing: the token is not kept between tries, so it is pasted once more.
  pasteAgain: 'Paste the token again to connect to this account.',
  // K12: which permission, and its role.
  missing: 'Missing: {permission}',
  // 5.3, Changes: the headline and its line.
  changes: 'You have changes that are not online — The tour online is the version from {date}.',
  // 5.3, Earlier versions: the headline after a put back.
  earlierOnline: 'An earlier version is online',
  // 5.4: {place unchanged} for Cloudflare.
  placeUnchanged: 'The tour online has not changed.',
  // 5.6, the account card's row names.
  accountRows: 'Account · Workers · Storage · Paid plan · Estimated',
  // 2.13: when another destination is in use.
  staysWhereItIs: 'Your tour stays where it is now. When you are happy with the Cloudflare address, change your links.',
  // 15 item 3: an account that already hosts other sites.
  separateAccount: 'This Cloudflare account already has {count} other sites or apps. A separate, free Cloudflare account for tours keeps them completely apart, with no extra work in Studio. / This Cloudflare account already has another site or app. A separate, free Cloudflare account for tours keeps them completely apart, with no extra work in Studio. — Use this account anyway',
  // 5.6: an action in the management view was refused or failed.
  notDone: 'Nothing was changed on Cloudflare.',
  // K54: the confirmation field must match.
  typeMatch: 'Type the name exactly as shown.',
  // Loading the management view.
  loading: 'Asking Cloudflare…',
  // 5.5, the recommendation card's {setup} and {why} for each situation of its table.
  cardFree: "Free plan, Cloudflare's address — Every file is served from the Cloudflare location nearest the visitor, with no charge for visits — 0",
  cardStorage: "Free plan, Cloudflare's address, the large files in Cloudflare's storage — Large files cannot be website files; storage is free up to 10 GB for the account — 0 up to 10 GB, then $0.015 a GB",
  cardPaid: "Cloudflare's paid plan — The free plan takes 20,000 files a tour — 5, plus storage beyond 10 GB",
  cardOwn: ', at an address on your own domain — Studio adds the address after the first publish. The domain’s own yearly price is separate.',
  // 5.5, Compare other ways: one row each, "Where visitors open it · A month · What you do in Cloudflare".
  rowFree: "At an address Cloudflare provides · $0 · Nothing",
  rowStorage: "At an address Cloudflare provides · $0 up to 10 GB of storage, then $0.015 a GB · Switch on storage once",
  rowPaid: "At an address Cloudflare provides · $5 · Choose the paid plan. It buys up to 100,000 files a tour, 500 tours and other sites on the account, and no daily limit on large-file fetches",
  rowOwn: "At an address on your own domain, managed by Cloudflare · The same, plus the domain's yearly price · Register a domain in Cloudflare (its yearly price is shown there) or add one you have; then Studio gives every tour an address on it",
  rowElsewhere: "At an address on a domain kept somewhere else · — · Studio cannot set this up yet. It needs a different Cloudflare product, or your domain's DNS moved to Cloudflare.",
  // 1 and 2.9: the three-line answer under "Why not put everything in Cloudflare's storage?".
  whyNotStorage: "It would not be faster. Files up to 25 MB are served from the Cloudflare location nearest each visitor, on every plan. Storage sits in one region and is read from there on each visit, so it is only for files too large for the web address.",
  // 5.6 and 10: when each thing stops costing money.
  stopsCosting: 'Taking a tour down stops visits at once; it costs nothing while down, except storage beyond the free 10 GB. Deleting a tour stops everything it used at once. The paid plan is charged until you cancel it in Cloudflare, to the end of the billing period.',
  stopPayingTitle: 'Stop paying…',
  // The tile's tag: Cloudflare publishing is built on the experimental branch (README 15) and not yet released.
  experimental: 'Experimental',
  // 5.4: a request got no answer, a dropped connection or a server error; Studio tries again by itself.
  // Not K19, which is only for Cloudflare asking Studio to slow down.
  retryWait: 'Cloudflare did not answer. Trying again in {n} seconds. / Cloudflare did not answer. Trying again in 1 second.',
  // 5.4: right after storage is switched on, Cloudflare can take a little while before it accepts files.
  storageReady: 'Cloudflare is still getting storage ready. Trying again in {n} seconds. / Cloudflare is still getting storage ready. Trying again in 1 second.',
  // storage-holds-something-else: the storage page in the dashboard, to see what is there.
  openStorage: "Open Cloudflare's storage ↗",
  // Leftovers: what an unfinished publish from this project may have left in Cloudflare. Studio removes one only
  // when this project's record names it, Cloudflare dates it after that publish began, and it holds nothing else.
  leftoversNote: 'An unfinished publish from this project may have left something in Cloudflare: {names}.',
  leftoversCheck: 'Check and remove…',
  leftoversChecking: 'Asking Cloudflare…',
  leftoversRemovable: '{name} was left by an unfinished publish from this project and holds nothing else. Studio can remove it.',
  leftoversRemove: 'Remove',
  leftoversRemoved: '{name} was removed.',
  leftoversGone: '{name} is no longer in Cloudflare.',
  // Why Studio leaves one where it is; the author can remove it in the dashboard.
  leftoversKept: '{name} is left where it is: {reason} If you no longer need it, remove it in Cloudflare.',
  leftoversOlder: 'Cloudflare says it was made before this project tried to publish there.',
  leftoversHoldsFiles: 'it holds files.',
  leftoversNotOurs: 'it does not carry this project\'s marks.',
  leftoversOtherVersions: 'it has versions Studio did not make for this tour.',
  leftoversNoAnswer: 'Cloudflare did not answer about it.',
  leftoversDismiss: 'Forget this',
  leftoversNotDone: 'Studio could not ask Cloudflare. Nothing was changed.',
  // Your tours on Cloudflare: a leftover of this project.
  leftoverTag: 'Left by an unfinished publish from this project',
  // K53's outcome, shown after Delete earlier versions: what Cloudflare really did.
  deletedVersions: 'Deleted {n} earlier versions.',
  deletedVersion: 'Deleted 1 earlier version.',
  skippedVersions: '{n} versions were not made by Studio for this tour and were left. You can remove them in Cloudflare.',
  skippedVersion: '1 version was not made by Studio for this tour and was left. You can remove it in Cloudflare.',
  nothingDeleted: 'Nothing was deleted.',
  // K53 when the storage figure is known to be nothing, or is not known (it is never left out silently).
  deleteFreesNothing: 'They keep no files in storage of their own. / It keeps no files in storage of its own.',
  deleteFreesUnknown: "Files in storage that only they used are deleted too; Studio cannot tell their size now. / Files in storage that only it used are deleted too; Studio cannot tell their size now.",
  // K53 when an earlier version was put back: the one online is not the newest, and newer versions go too.
  deleteOthersTitle: 'Delete the {n} other versions of "{title}"? / Delete the other version of "{title}"?',
  deleteOthersOnline: 'The version online, which was put back, stays as it is. The {newer} newer versions are deleted with the older ones.',
  deleteOtherOnline: 'The version online, which was put back, stays as it is. The 1 newer version is deleted with the older ones.',
  // K4, large files: what storage already has is not sent and not counted in {sent} of {total}.
  alreadyStored: '{n} already stored',
  // K36 when the name now holds another tour or something else (R12): this project's tour was deleted there.
  placeTakenHeadline: 'This tour is no longer online at {name}',
  placeTaken: 'It was deleted from Cloudflare, and the name {name} is now used by another tour or site. Nothing of it belongs to this project any more.',
  // K51, Storage row: Cloudflare's account figure lags behind (the owner saw 0 MB beside a tour holding 98.2 MB).
  storageLags: "At least this much: Cloudflare's own figure for the account ({size}) can take a while to catch up.",
  allStored: 'all {n} already stored / already stored',
  // K52 when the tour also has an own address (CF12): both addresses stop working, in place of "{address} stops working."
  bothStop: '{address} and {own address} stop working.',
  // Technical details: copies how Cloudflare lists one version (for a report when versions are not recognised).
  copyVersionShape: 'Copy how Cloudflare lists a version',
  versionShapeCopied: 'Copied.',
} as const;

// K10's "Create one free ↗": Cloudflare's sign-up page (not an account page, so not in the table below).
export const cloudflareSignUp = 'https://dash.cloudflare.com/sign-up';

// Every link into Cloudflare's dashboard (README 15 item 6), with the page it must land on. The address
// itself is built by desktop/cloudflare/links.cjs (generic form first, account form as the fallback);
// the release gate (plan CF14) opens each one signed in and signed out.
export const cloudflareDashboardPages = {
  'api-tokens': {label: 'Open Cloudflare to create a token ↗', landsOn: 'Account API Tokens, Create Token form'},
  r2: {label: 'Switch on storage in Cloudflare ↗', landsOn: 'Storage & databases → R2 → Overview'},
  'workers-overview': {label: 'Open in Cloudflare ↗', landsOn: 'Workers & Pages overview'},
  'workers-plans': {label: "See Cloudflare's plans ↗", landsOn: 'Workers & Pages → Plans'},
  billing: {label: 'Open Cloudflare billing ↗', landsOn: 'Billing'},
  'billable-usage': {label: 'See what Cloudflare charges ↗', landsOn: 'Billing → Billable usage'},
  subscriptions: {label: 'Open Cloudflare billing ↗', landsOn: 'Billing → Subscriptions'},
  worker: {label: 'Open in Cloudflare ↗', landsOn: 'Workers & Pages → the tour'},
  'worker-settings': {label: 'Open in Cloudflare ↗', landsOn: 'Workers & Pages → the tour → Settings'},
  'add-domain': {label: 'Add the domain in Cloudflare ↗', landsOn: 'Add a domain (onboarding a domain to Cloudflare)'},
} as const;

// ---------------------------------------------------------------------------
// A problem's words when the desktop could not give a value its sentence names (README main 6.5:
// the screen never shows a placeholder). The sentence, or headline, here replaces the one whose
// placeholder stayed empty; anything without an entry loses only the sentences that named it.
export const problemsWithoutValues: Readonly<Record<string, {headline?: string; sentence?: string}>> = {
  'upload-interrupted': {sentence: 'The connection dropped before everything was sent. {place unchanged}'},
  'upload-stopped': {sentence: 'Not everything was sent. {place unchanged}'},
  'files-missing': {headline: 'Files this tour needs are missing'},
  'service-says': {sentence: 'It answered in a way Studio did not expect.'},
  'web-page-failed': {sentence: 'GitHub has the new version, but reported a problem building the web page, which still shows an earlier version.'},
  'no-permission': {sentence: 'This account is not allowed to open or upload to the tour. Sign in with the account that owns it, or ask its owner to add you.'},
  'place-gone': {sentence: 'The tour was deleted or renamed, or this account can no longer open it.'},
  'published-missing': {sentence: 'The tour Studio sent is no longer on GitHub. It may have been deleted there. Publishing puts this project\'s tour there again.'},
  'file-in-the-way': {sentence: 'The website folder has a file Studio did not put there, in a spot the tour needs. Move or rename it, then publish again.'},
  'looks-private': {sentence: 'A file in the tour looks like it contains a password or key. Nothing was uploaded. Take it out of the tour, then publish again.'},
  'private-in-history': {sentence: 'Some private files are in the website folder\'s earlier versions. Nothing was uploaded. Removing them needs a separate tool; see Technical details.'},
  'no-space': {sentence: 'There is not enough free space to build the website.'},
  'account-address-needed': {sentence: 'Every tour from this account will be at an address under this name. It is public, and you choose it once.'},
  'different-tour': {sentence: 'That name holds another tour published from Studio. If you publish there, this tour replaces it online. Its earlier versions are kept.'},
  'different-tour-storage': {sentence: 'Cloudflare\'s storage for that name holds the large files of another tour published from Studio. If you publish there, this tour takes that storage over, and the other tour\'s large files there may be removed once no version uses them.'},
  'holds-something-else-replaced': {sentence: 'Something with this name appeared in this Cloudflare account while Studio was creating the tour there, and Cloudflare may have replaced it with this tour. That cannot be undone. Studio did not switch the address on. Check it in Cloudflare before you publish again.'},
  'too-many-workers': {sentence: 'Cloudflare\'s plan for this account allows no more Workers. Nothing was sent.'},
  'not-showing': {sentence: 'Cloudflare accepted the new version, but the live tour still shows an earlier one.'},
  'storage-off': {sentence: 'Some files in this tour are larger than 25 MB and have to go into Cloudflare\'s storage (R2). It has a free allowance, but Cloudflare asks you to switch it on once. Nothing was sent.'},
};

// "{place unchanged}" for each destination (README main 6.5): left out for a folder.
export const placeUnchanged: Readonly<Record<'local' | 'github' | 'cloudflare', string>> = {
  local: '', github: 'GitHub has not changed.', cloudflare: cloudflareLines.placeUnchanged,
};

const UNFILLED = /\{[^{}]+\}/;
// Drops each sentence that still names an empty value; a headline loses just the placeholder.
function withoutUnfilled(text: string, headline: boolean): string {
  if (headline) return text.replace(/\{[^{}]+\}\s*/g, '').replace(/^\s*(\S)/, (m, c: string) => c.toUpperCase()).trim();
  return text.split(/(?<=[.!?])\s+/).filter((sentence) => !UNFILLED.test(sentence)).join(' ').trim();
}

/** A problem's headline and sentence with `values` filled in, never with a placeholder left on screen. */
// The value whose number chooses a problem's form for one (countForms): files missing, files over 25 MB, files sent.
const problemCount: Readonly<Record<string, string>> = {'files-missing': 'count', 'storage-off': 'n', 'upload-interrupted': 'sent', 'upload-stopped': 'sent', 'rate-limited': 'sent'};
const asNumber = (value: unknown): number => typeof value === 'number' ? value : typeof value === 'string' && /^[\d,]+$/.test(value) ? Number(value.replace(/,/g, '')) : NaN;
export function fillProblem(code: string, entry: {headline: string; sentence: string}, values: Readonly<Record<string, string | number | null | undefined>>) {
  const known = Object.fromEntries(Object.entries(values).filter(([, v]) => v !== undefined && v !== null && v !== ''));
  // "0 of 0 were sent" says nothing: a count of nothing is left out, so the sentence without it is used.
  if (asNumber(known.total) === 0) { delete known.sent; delete known.total; }
  const n = asNumber(known[problemCount[code] ?? '']);
  const words = (part: 'headline' | 'sentence') => {
    let text = fill(byCount(entry[part], n), known).trim();
    if (UNFILLED.test(text) && problemsWithoutValues[code]?.[part] !== undefined) text = fill(problemsWithoutValues[code][part]!, known).trim();
    return UNFILLED.test(text) ? withoutUnfilled(text, part === 'headline') : text;
  };
  return {headline: words('headline'), sentence: words('sentence')};
}

// A publish that did not finish, as it goes into the editor's status history (Help → status log).
// The editor's status history (the log behind the status line): one line for each step of a publish, for every
// destination. Never a token or a signed address: every line passes through publish-log.ts's scrub().
export const publishLogLines = {
  failed: 'Publishing to {destination} did not finish: {headline}. {technical}',
  start: 'Publishing to {destination} started: {where}.',
  stage: '{destination}: {stage}',
  counts: '{destination}: {stage} — {sent} of {total} files to send ({bytes}). / {destination}: {stage} — {sent} of 1 file to send ({bytes}). / {destination}: {stage} — nothing to send.',
  unchanged: '{destination}: {count} files Cloudflare already has were not sent again. / {destination}: 1 file Cloudflare already has was not sent again.',
  sentAll: '{destination}: {stage} — {sent} files sent ({bytes}). / {destination}: {stage} — 1 file sent ({bytes}).',
  filesSent: '{sent} files sent ({bytes}) / 1 file sent ({bytes})',
  rate: '{destination}: Cloudflare asked Studio to slow down, continuing in {seconds} ({count} so far).',
  retry: '{destination}: Cloudflare did not answer ({why}); trying again in {seconds} ({count} so far).',
  storage: '{destination}: Cloudflare is still getting storage ready; trying again in {seconds} ({count} so far).',
  done: 'Published to {destination} in {took}: {what}.',
  nothingChanged: 'Published to {destination} in {took}: nothing had changed, nothing was sent.',
  version: 'version {id}',
  address: 'at {address}',
  stopped: 'Publishing to {destination} was stopped after {took}. {technical}',
  waitsTotal: '{waits} on the way',
  rateWaits: '{n} slow-down waits / 1 slow-down wait',
  retries: '{n} retries / 1 retry',
  and: '{a} and {b}',
  putBack: 'Putting back on {destination} the version {id}.',
  putBackDone: 'Put back on {destination} in {took}: version {id} is online.',
  deleteStart: 'Deleting the earlier versions on {destination}.',
  deleteDone: '{destination}: {outcome}',
  // Issue #45: why Studio cannot use the GitHub sign-in, once per change; no token, no e-mail.
  signIn: 'GitHub sign-in: {headline}. {technical}',
  connect: 'Connecting to the tour on {destination} did not finish: {headline}. {technical}',
};

// Before publishing (issue #44): scenes whose card picture or Walk visitors will not get. A warning, never a refusal:
// "Publish anyway" publishes with the same settings and leaves out only what cannot be shown.
export const sceneReadinessWording = {
  // The panel's own strings are W1 to W4 in publishWording; these lines are filled per scene.
  picture: {
    missing: 'Its picture file {reference} is missing.',
    moved: 'Its picture points to {reference}, an old place that no longer exists.',
    unreadable: 'Its picture cannot be read as an image.',
    none: 'It has no picture yet.',
  },
  // Issue #21: the side-by-side picture VR cards show; without it they show the scene's flat picture.
  // A view's preview (its line names the view first).
  stereoView: 'View “{name}”:',
  stereo: {
    missing: 'Its 3D preview for VR {reference} is missing. Headset visitors see its flat picture instead.',
    moved: 'Its 3D preview for VR points to {reference}, an old place that no longer exists. Headset visitors see its flat picture instead.',
    unreadable: 'Its 3D preview for VR cannot be read as an image. Headset visitors see its flat picture instead.',
    // A pair captured by an earlier Studio (media/stereo-capture-<id>.jpg, far too deep): not shown; Studio captures it again when it shows the scene or the view.
    outdated: 'Its 3D preview for VR was made by an earlier version of Studio, so headset visitors see its flat picture instead. Refresh starting screenshot, in the scene’s properties, makes it again.',
    outdatedView: 'Its 3D preview for VR was made by an earlier version of Studio, so headset visitors see its flat picture instead. Show this view in Studio and it is made again.',
  },
  fallback: {
    other: 'Visitors see another picture of the scene instead.',
    none: 'Visitors see a plain card. Open the scene and choose Refresh starting screenshot, or choose a picture.',
  },
  collision: {
    none: 'No collision is set up, so Walk is not available there.',
    missing: 'Its collision {reference} is missing from the tour files, so Walk is not available there.',
    unreadable: 'Its collision file {reference} cannot be read, so Walk is not available there.',
    'old-kind': 'Its collision was made by an older Studio, so Walk is not available there. Generate collision again.',
  },
} as const;
