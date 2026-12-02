// Local bench server for a USB-connected Quest. Loopback only.
//
//   node repros/quest-pixel-cost/server.mjs [--root <dir>] [--port 8765] [--cdp 9222]
//
// 1. Serves <root> as static files (Range supported, never cached).
// 2. POST /sink/<name> stores the body in <root>/../results/<name>.
// 3. Relays a few Chrome DevTools commands to the Quest browser tab, so a bench
//    page can be opened, started and inspected without touching the headset:
//      POST /cdp  {"op":"list"} | {"op":"open","url":...} | {"op":"close","id":...}
//                 | {"op":"eval","match":"<url substring>","expression":"...","userGesture":true}
//    The same JSON dropped as <root>/../commands/<id>.json is answered in
//    <root>/../commands/<id>.result.json.
//
// It runs no programs and reads or writes nothing outside those three folders.
// The Quest reaches it through `adb reverse tcp:<port> tcp:<port>`; DevTools is
// reached through `adb forward tcp:<cdp> localabstract:chrome_devtools_remote`.
import http from "node:http";
import fs from "node:fs";
import fsp from "node:fs/promises";
import path from "node:path";
import { parseArgs } from "node:util";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const { values } = parseArgs({ options: {
  root: { type: "string", default: path.resolve(here, "../../test-output/claude-bench/site") },
  port: { type: "string", default: "8765" },
  cdp: { type: "string", default: "9222" },
} });
const root = path.resolve(values.root), port = Number(values.port);
const results = path.resolve(root, "../results"), commands = path.resolve(root, "../commands");
const cdp = "http://127.0.0.1:" + Number(values.cdp);
for (const dir of [root, results, commands]) fs.mkdirSync(dir, { recursive: true });

const types = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".mjs": "text/javascript",
  ".json": "application/json", ".css": "text/css", ".webp": "image/webp", ".png": "image/png",
  ".wasm": "application/wasm", ".txt": "text/plain; charset=utf-8", ".bin": "application/octet-stream" };

async function cdpCommand(request) {
  const list = async () => (await fetch(cdp + "/json/list")).json();
  if (request.op === "list") return (await list()).map(({ id, type, url, title }) => ({ id, type, url, title }));
  if (request.op === "open") {
    const reply = await fetch(cdp + "/json/new?" + encodeURIComponent(request.url), { method: "PUT" });
    const tab = await reply.json();
    return { id: tab.id, url: tab.url };
  }
  if (request.op === "close") return { closed: (await fetch(cdp + "/json/close/" + encodeURIComponent(request.id))).ok };
  if (request.op === "eval") {
    const tab = (await list()).find((t) => t.type === "page" && t.url.includes(request.match ?? ""));
    if (!tab) throw Error("No Quest tab matches " + JSON.stringify(request.match));
    const socket = new WebSocket(tab.webSocketDebuggerUrl);
    try {
      await new Promise((ok, fail) => { socket.onopen = ok; socket.onerror = () => fail(Error("DevTools socket failed")); });
      const reply = await new Promise((ok, fail) => {
        const timer = setTimeout(() => fail(Error("DevTools evaluation timed out")), request.timeoutMs ?? 20000);
        socket.onmessage = (event) => {
          const message = JSON.parse(event.data);
          if (message.id === 1) { clearTimeout(timer); ok(message); }
        };
        socket.send(JSON.stringify({ id: 1, method: "Runtime.evaluate", params: {
          expression: request.expression, userGesture: !!request.userGesture,
          awaitPromise: request.awaitPromise !== false, returnByValue: true } }));
      });
      if (reply.error) throw Error(reply.error.message);
      const { result, exceptionDetails } = reply.result;
      if (exceptionDetails) throw Error(exceptionDetails.exception?.description ?? exceptionDetails.text);
      return { url: tab.url, value: result.value ?? null };
    } finally { socket.close(); }
  }
  throw Error("Unknown op " + JSON.stringify(request.op));
}
const answer = async (request) => {
  try { return { ok: true, result: await cdpCommand(request) }; }
  catch (error) { return { ok: false, error: String(error?.message ?? error) }; }
};
const body = (req, limit) => new Promise((ok, fail) => {
  const chunks = []; let size = 0;
  req.on("data", (c) => { size += c.length; if (size > limit) { fail(Error("Body too large")); req.destroy(); } else chunks.push(c); });
  req.on("end", () => ok(Buffer.concat(chunks))); req.on("error", fail);
});

const server = http.createServer(async (req, res) => {
  try {
    if (![`127.0.0.1:${port}`, `localhost:${port}`].includes(req.headers.host)) return void res.writeHead(403).end();
    const url = new URL(req.url, "http://127.0.0.1");
    const name = decodeURIComponent(url.pathname);
    if (req.method === "POST" && name.startsWith("/sink/")) {
      const file = path.basename(name);
      if (!/^[\w.-]{1,120}$/.test(file) || file.startsWith(".")) return void res.writeHead(400).end();
      await fsp.writeFile(path.join(results, file), await body(req, 256 << 20));
      return void res.writeHead(204).end();
    }
    if (req.method === "POST" && name === "/cdp") {
      const reply = JSON.stringify(await answer(JSON.parse((await body(req, 1 << 20)).toString())));
      return void res.writeHead(200, { "Content-Type": "application/json" }).end(reply);
    }
    if (!["GET", "HEAD"].includes(req.method)) return void res.writeHead(405).end();
    const file = path.resolve(root, "." + (name.endsWith("/") ? name + "index.html" : name));
    if (file !== root && !file.startsWith(root + path.sep)) return void res.writeHead(403).end();
    const stat = await fsp.stat(file).catch(() => null);
    if (!stat?.isFile()) return void res.writeHead(404).end();
    const headers = { "Content-Type": types[path.extname(file).toLowerCase()] ?? "application/octet-stream",
      "Cache-Control": "no-store", "Accept-Ranges": "bytes" };
    const range = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range ?? "");
    let start = 0, end = stat.size - 1, status = 200;
    if (range && (range[1] || range[2])) {
      if (range[1]) { start = Number(range[1]); if (range[2]) end = Math.min(end, Number(range[2])); }
      else start = Math.max(0, stat.size - Number(range[2]));
      if (start > end || start >= stat.size) return void res.writeHead(416, { "Content-Range": `bytes */${stat.size}` }).end();
      status = 206; headers["Content-Range"] = `bytes ${start}-${end}/${stat.size}`;
    }
    headers["Content-Length"] = end - start + 1;
    res.writeHead(status, headers);
    if (req.method === "HEAD" || stat.size === 0) return void res.end();
    fs.createReadStream(file, { start, end }).on("error", () => res.destroy()).pipe(res);
  } catch (error) {
    if (!res.headersSent) res.writeHead(500, { "Content-Type": "text/plain" });
    res.end(String(error?.message ?? error));
  }
});

// File-drop command channel.
const seen = new Set();
setInterval(async () => {
  for (const entry of await fsp.readdir(commands).catch(() => [])) {
    if (!entry.endsWith(".json") || entry.endsWith(".result.json") || seen.has(entry)) continue;
    seen.add(entry);
    const out = path.join(commands, entry.replace(/\.json$/, ".result.json"));
    if (fs.existsSync(out)) continue;
    let reply;
    try { reply = await answer(JSON.parse(await fsp.readFile(path.join(commands, entry), "utf8"))); }
    catch (error) { reply = { ok: false, error: String(error?.message ?? error) }; }
    await fsp.writeFile(out, JSON.stringify(reply));
    console.log(new Date().toISOString(), entry, reply.ok ? "ok" : reply.error);
  }
}, 250).unref?.();

server.listen(port, "127.0.0.1", () => {
  console.log(`Quest bench server on http://127.0.0.1:${port}/`);
  console.log(`  site     ${root}\n  results  ${results}\n  commands ${commands}\n  DevTools ${cdp}`);
  console.log("Leave this window open. Ctrl+C stops it.");
});
