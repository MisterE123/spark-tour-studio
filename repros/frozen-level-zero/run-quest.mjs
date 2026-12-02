import { execFile } from "node:child_process";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { parseArgs, promisify } from "node:util";
import { setTimeout as delay } from "node:timers/promises";

// Use a stationary, tracked Quest. Do not wear it during the heavy draw phases.
// node repros/frozen-level-zero/run-quest.mjs --adb <adb executable> [--serial <device>] north:sweep aerial:sweep
// Add --cutoffs 70,97.5,off to limit a sweep to those three conditions.
const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    adb: { type: "string", default: "adb" },
    serial: { type: "string" },
    url: { type: "string", default: "http://127.0.0.1:63942/index.html" },
    cdp: { type: "string", default: "63880" },
    output: { type: "string" },
    cutoffs: { type: "string" },
    images: { type: "boolean" },
    "image-cutoffs": { type: "string" },
    "images-only": { type: "boolean" },
    "image-ref": { type: "string" },
  },
});
const fullSweep = ["off", "99", "50", "90", "99.9", "70", "95", "99.5", "60", "80", "97.5", "85"];
const sweep = values.cutoffs?.split(",") ?? fullSweep;
const imageCutoffs = values["image-cutoffs"]?.split(",") ?? ["off", "70", "97.5", "off"];
const imageOnly = values["images-only"] === true;
const wantsImages = values.images || imageOnly;
const supported = new Set(fullSweep);
if ([...sweep, ...imageCutoffs].some((cutoff) => !supported.has(cutoff))) throw Error("Unsupported opacity cutoff");
const choices = new Set(["sweep", ...supported]);
if (!positionals.length || positionals.some((trial) => {
  const [scene, choice, extra] = trial.split(":");
  return extra !== undefined || !["north", "aerial", "roman"].includes(scene) || !choices.has(choice);
})) {
  throw Error("Supply a scene and cutoff, such as north:99.9, or a full comparison such as north:sweep");
}
const base = new URL(values.url);
const cdp = new URL("http://127.0.0.1:" + values.cdp);
const directory = path.resolve(values.output ?? path.join("test-output", "compact-l0-quest-" + Date.now()));
const call = promisify(execFile);
const adb = async (...args) => {
  const select = values.serial ? ["-s", values.serial] : [];
  return (await call(values.adb, [...select, ...args], { encoding: "utf8", timeout: 8000, windowsHide: true })).stdout.trim();
};

async function request(url, timeout = 4000) {
  const response = await fetch(url, { signal: AbortSignal.timeout(timeout) });
  if (!response.ok) throw Error(response.status + " " + url);
  return response;
}

function matchesTab(candidate, url) {
  if (candidate.type !== "page" || !candidate.url) return false;
  const address = new URL(candidate.url);
  return address.origin === url.origin && address.pathname === url.pathname &&
    address.searchParams.get("trial") === url.searchParams.get("trial");
}

async function findTab(url, create = false) {
  let connectionError;
  for (let attempt = 0; attempt < 25; attempt++) {
    const list = await request(new URL("/json/list", cdp)).then((reply) => {
      connectionError = undefined;
      return reply.json();
    }).catch((error) => {
      connectionError = error;
      return [];
    });
    const tab = list.find((candidate) => matchesTab(candidate, url));
    if (tab) return tab;
    await delay(400);
  }
  if (create && !connectionError) {
    const endpoint = new URL("/json/new?" + encodeURIComponent(url.href), cdp);
    const response = await fetch(endpoint, { method: "PUT", signal: AbortSignal.timeout(5000) });
    if (response.ok) return response.json();
  }
  throw Error(connectionError ? "Quest Browser remote debugger is unavailable" : "Quest Browser did not open the benchmark tab");
}

async function openDebugger(tab, errors) {
  const socket = new WebSocket(tab.webSocketDebuggerUrl);
  const pending = new Map();
  let nextId = 0;
  socket.addEventListener("message", ({ data }) => {
    const message = JSON.parse(data);
    if (message.id) {
      pending.get(message.id)?.(message);
    } else if (["Runtime.exceptionThrown", "Inspector.targetCrashed", "Inspector.detached"].includes(message.method) ||
        (message.method === "Log.entryAdded" && message.params.entry.level === "error")) {
      errors.push({ event: message.method, ...message.params });
    }
  });
  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      socket.close();
      reject(Error("Quest Browser debugger did not connect"));
    }, 8000);
    socket.addEventListener("open", () => { clearTimeout(timer); resolve(); }, { once: true });
    socket.addEventListener("error", () => { clearTimeout(timer); reject(Error("Quest Browser debugger connection failed")); }, { once: true });
  });
  const command = (method, params = {}, timeout = 30000) => new Promise((resolve, reject) => {
    const id = ++nextId;
    const timer = setTimeout(() => {
      pending.delete(id);
      reject(Error(method + " timed out"));
    }, timeout);
    pending.set(id, (message) => {
      clearTimeout(timer);
      pending.delete(id);
      if (message.error || message.result?.exceptionDetails) reject(Error(JSON.stringify(message.error ?? message.result.exceptionDetails)));
      else resolve(message.result);
    });
    socket.send(JSON.stringify({ id, method, params }));
  });
  const evaluate = async (expression, userGesture = false, awaitPromise = false) =>
    (await command("Runtime.evaluate", { expression, userGesture, awaitPromise, returnByValue: true },
      awaitPromise ? 90000 : 30000)).result.value;
  return { command, evaluate, close: () => socket.close() };
}

function validate(state, compact) {
  const errors = [];
  const selected = state.input?.actual;
  if (state.phase !== "done" || state.errors?.length) errors.push("Benchmark ended in " + state.phase + ": " + (state.errors ?? []).join("; "));
  if (!(selected > 0 && selected <= state.input?.expected) || state.input?.loading !== 0 ||
      selected !== state.compact?.expected || selected !== state.compact?.actual ||
      state.input?.expected !== state.compact?.original || compact !== state.compact?.cutoff ||
      !/^[a-f0-9]{64}$/.test(state.compact?.signature ?? "") ||
      (compact === "off" && selected !== state.input?.expected)) {
    errors.push("Timed input does not match the expected source or compacted count");
  }
  if (state.eyes?.length !== 2 || state.eyes.some((rect) => !(rect[2] > 0 && rect[3] > 0)) || !(state.rate > 0)) errors.push("No native stereo viewport or display refresh rate");
  if (state.anchorEyes?.length !== 2 ||
      state.anchorEyes.some(({ positionErrorM, axisError }) => !(positionErrorM <= 0.005 && axisError <= 0.005))) {
    errors.push("The native stereo camera did not align to the saved pose");
  }
  const phases = state.runs?.map((run) => run.kind).join(",");
  if (phases !== "blank,frozen,blank,frozen,project only,blank" || state.sorts !== 1 ||
      state.order?.submitted !== selected || !(state.order?.visible > 0)) {
    errors.push("Missing timed phases or single frozen sort");
  }
  for (const run of state.runs ?? []) {
    const blank = run.kind === "blank";
    if (run.headTravel > 0.01) errors.push("Tracked position moved during " + run.kind + " (" + run.headTravel.toFixed(3) + " m)");
    if (run.maxAnchorTranslationM > 0.01 || run.maxAnchorRotationDeg > 1) {
      errors.push("Tracked pose departed from the captured anchor during " + run.kind);
    }
    if (run.hidden || !run.orderStable || !run.inputStable || !run.intervals?.length ||
        run.intervalMs?.n !== run.intervals.length || run.visible !== (run.kind === "frozen") ||
        run.intervals.some((interval) => !Number.isFinite(interval) || interval <= 0) ||
        run.sorts !== 1 || run.submitted !== selected ||
        (run.eyes && JSON.stringify(run.eyes) !== JSON.stringify(state.eyes)) ||
        (blank ? (run.projected !== null || run.projections !== 0) :
          (run.projected !== selected || !(run.projections > 0))) ||
        (run.visible ? !(run.draws > 0) : run.draws !== 0)) {
      errors.push("Invalid benchmark samples for " + run.kind);
    }
  }
  return errors;
}

function comparisons(result) {
  if (result.compact !== "sweep") {
    return [{ scene: result.scene, compact: result.compact, state: result.state }];
  }
  return (result.state?.trials ?? []).map((state) => ({
    scene: result.scene, compact: state.compact?.cutoff, state,
  }));
}

function validateResult(result) {
  const { state } = result;
  if (!state) return ["The page did not publish benchmark state"];
  if (result.compact !== "sweep") return validate(state, result.compact);
  const checks = comparisons(result);
  const errors = checks.flatMap(({ compact, state }) => validate(state, compact)
    .map((message) => compact + " · " + message));
  if (state.phase !== "done" || state.errors?.length) {
    errors.unshift("Sweep ended in " + state.phase + ": " + (state.errors ?? []).join("; "));
  }
  if (checks.map(({ compact }) => compact).join(",") !== sweep.join(",")) {
    errors.unshift("The sweep did not finish all cutoffs in their requested order");
  }
  return errors;
}

async function captureImages(client, result, label) {
  const output = path.join(directory, label + "-images.json");
  const images = { scene: result.scene, source: result.state.compact.signature, results: [] };
  try {
    await delay(2500);
    for (const cutoff of imageCutoffs) {
      const pair = await client.evaluate("window.compareCompact(" + JSON.stringify(cutoff) + ",false)", false, true);
      images.results.push(pair);
      await writeFile(output, JSON.stringify(images, null, 2) + "\n");
      console.log(label, "Quest image comparison", cutoff, pair.submitted, pair.visible);
    }
  } catch (error) {
    images.error = error.message;
    await writeFile(output, JSON.stringify(images, null, 2) + "\n");
    console.error(label, "Image comparison failed", images.error);
    process.exitCode = 1;
  }
}

async function runTrial(trial, index) {
  const [scene, compact] = trial.split(":");
  const url = new URL(base);
  url.searchParams.set("scene", scene);
  if (compact === "sweep") url.searchParams.set("sweep", sweep.join(","));
  else url.searchParams.set("compact", compact);
  if (wantsImages) url.searchParams.set("images", "");
  if (values["image-ref"]) url.searchParams.set("imageRef", values["image-ref"]);
  url.searchParams.set("trial", Date.now().toString(36));
  const label = String(index + 1).padStart(2, "0") + "-" + scene + "-" + compact;
  const result = { scene, compact, url: url.href, started: new Date().toISOString(), state: null, browserErrors: [], pollErrors: [] };
  const saveResult = () => writeFile(path.join(directory, label + ".json"), JSON.stringify(result, null, 2) + "\n");
  let tab, client;
  try {
    const launch = await adb("shell", "am", "start", "-a", "android.intent.action.VIEW",
      "-d", "'" + url.href + "'", "-n", "com.oculus.browser/.OculusLauncherActivity");
    result.launch = launch;
    if (/Error:/.test(launch)) throw Error(launch);
    tab = await findTab(url, true);
    client = await openDebugger(tab, result.browserErrors);
    await client.command("Runtime.enable");
    await client.command("Log.enable");
    await client.command("Page.bringToFront");
    if (!tab.url || tab.url === "about:blank") await client.command("Page.navigate", { url: url.href });
    let clicked = false, previous = "", failures = 0;
    const deadline = Date.now() + 390000;
    while (Date.now() < deadline) {
      let state;
      try {
        state = await client.evaluate("window.benchmark");
        failures = 0;
      } catch (error) {
        result.pollErrors.push({ at: new Date().toISOString(), message: error.message });
        await saveResult();
        if (++failures >= 3) throw error;
        client.close();
        tab = await findTab(url);
        client = await openDebugger(tab, result.browserErrors);
        await client.command("Runtime.enable");
        continue;
      }
      if (state) {
        if (result.state?.frame > state.frame && result.state.phase !== "loading") {
          throw Error("The Quest Browser reloaded during the benchmark");
        }
        result.state = state;
        const progress = [state.phase, state.message, state.compact?.cutoff, state.runs?.length, state.errors?.[0]].filter(Boolean).join(" · ");
        if (progress !== previous) {
          console.log(label, progress);
          await saveResult();
        }
        previous = progress;
        if (["done", "failed"].includes(state.phase)) break;
        if (state.phase === "ready" && !clicked) {
          if (imageOnly) break;
          clicked = await client.evaluate("(() => { const button = document.querySelector('button'); if (!button || button.disabled) return false; button.click(); return true; })()", true);
        }
      }
      await delay(1200);
    }
    result.validationErrors = imageOnly
      ? (result.state?.phase === "ready" ? [] : ["The Quest Browser did not reach the image capture state"])
      : validateResult(result);
    if (wantsImages && !result.validationErrors.length) {
      result.timingFinished = new Date().toISOString();
      await saveResult();
      await captureImages(client, result, label);
    }
  } catch (error) {
    result.validationErrors = [error.message];
  } finally {
    client?.close();
    const list = await request(new URL("/json/list", cdp)).then((reply) => reply.json()).catch(() => []);
    const tabs = new Set(list.filter((candidate) => matchesTab(candidate, url)).map((candidate) => candidate.id));
    if (tab) tabs.add(tab.id);
    for (const id of tabs) await request(new URL("/json/close/" + id, cdp)).catch(() => {});
    result.finished = new Date().toISOString();
    await saveResult();
  }
  console.log(label, result.validationErrors.length ? result.validationErrors.join(" | ") : imageOnly ? "Image capture session ended" :
    JSON.stringify(comparisons(result).map(({ compact, state }) => ({
      compact, submitted: state.input.actual,
      frozenMs: state.runs.filter((run) => run.visible).map((run) => Number(run.intervalMs.median.toFixed(1))),
      projectOnlyMs: Number(state.runs.find((run) => run.kind === "project only").intervalMs.median.toFixed(1)),
    }))));
  return result;
}

if (base.protocol === "http:" && base.hostname !== "127.0.0.1") throw Error("Use the Quest's loopback origin through ADB reverse, or use trusted HTTPS");
await request(base);
const device = await adb("get-state");
if (device !== "device") throw Error("Connect and authorize the Quest's debugger");
await mkdir(directory, { recursive: true });
console.log("Quest benchmark output:", directory);
if (base.protocol === "http:") await adb("reverse", "tcp:" + base.port, "tcp:" + base.port);
await adb("forward", "tcp:" + cdp.port, "localabstract:chrome_devtools_remote");
const results = [];
for (const [index, trial] of positionals.entries()) {
  results.push(await runTrial(trial, index));
  if (index + 1 < positionals.length) await delay(2500);
}
await writeFile(path.join(directory, "summary.json"), JSON.stringify(results.map((result) => ({
  scene: result.scene, requested: result.compact, validationErrors: result.validationErrors,
  cutoffs: comparisons(result).map(({ compact, state }) => ({
    compact, eyes: state?.eyes, rate: state?.rate, submitted: state?.input?.actual,
  })),
})), null, 2) + "\n");
const comparison = imageOnly ? [] : results.filter((result) => result.validationErrors.length === 0).flatMap(comparisons);
if (comparison.some(({ state }) => JSON.stringify([state.rate, state.eyes]) !== JSON.stringify([comparison[0].state.rate, comparison[0].state.eyes]))) {
  console.error("The native viewport or refresh rate changed between trials.");
  process.exitCode = 1;
}
for (const scene of new Set(comparison.map((result) => result.scene))) {
  const signatures = new Set(comparison.filter((result) => result.scene === scene)
    .map(({ state }) => state.compact.signature));
  if (signatures.size !== 1) {
    console.error("The captured source changed between trials for " + scene + ".");
    process.exitCode = 1;
  }
}
if (results.some((result) => result.validationErrors.length)) process.exitCode = 1;
