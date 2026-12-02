// Prepare the rank on a desktop WebGPU adapter, then test actual stock sorts
// and renders of each compact collection. Desktop FPS is not a Quest proxy.
import { chromium } from "playwright";
import fs from "node:fs/promises";
import path from "node:path";

const [base, root, results, scene, ...args] = process.argv.slice(2);
if (!base || !root || !results || !["north","aerial","roman"].includes(scene))
  throw Error("Usage: node run-desktop.mjs <base-url> <staged-root> <result-dir> <scene> [--reuse-mask] [opacity ...]");
const prepare = !args.includes("--reuse-mask");
const prepareOnly = args.includes("--prepare-only");
const cutoffs = args.filter(v => !["--reuse-mask","--prepare-only"].includes(v));
const sceneDir = path.join(results, scene);
await fs.mkdir(sceneDir, {recursive:true});
const browser = await chromium.launch({channel:"chrome",headless:true,args:["--enable-unsafe-webgpu","--disable-background-timer-throttling","--js-flags=--max-old-space-size=6000"]});
try {
  const page = await browser.newPage({ignoreHTTPSErrors:true,acceptDownloads:true});
  const saves = new Map();
  page.on("download", d => {
    const name = d.suggestedFilename();
    if (!/^[\w.-]+$/.test(name)) throw Error("Unexpected filename");
    const dest = /^rank-\d+\.bin$/.test(name) ? path.join(root,scene,name) : path.join(sceneDir,name);
    saves.set(name, d.saveAs(dest));
  });
  page.on("pageerror", e=>console.error("PAGE:",e.message));
  page.on("console", m=>{if(m.type()==="error")console.error(m.text().slice(0,450))});
  page.on("crash", ()=>console.error("Browser tab crashed",scene));
  async function waitFile(name) {
    for (let i=0; !saves.has(name) && i<600; i++) await new Promise(r=>setTimeout(r,100));
    if (!saves.has(name)) throw Error("Missing download " + name);
    await saves.get(name);
    saves.delete(name);
  }
  const url = new URL("index.html",base);
  url.searchParams.set("scene",scene);
  if (!prepareOnly) url.searchParams.set("images","");
  if (prepare) url.searchParams.set("prepare","");
  await page.goto(url.href);
  await page.waitForFunction(()=>["ready","failed"].includes(window.benchmark?.phase),null,{timeout:1800000});
  const start = await page.evaluate(()=>window.benchmark);
  if (start.phase==="failed") throw Error(JSON.stringify(start.errors));
  if (prepare) {
    await page.evaluate(()=>window.exportRank());
    const stem = "rank-" + start.mask.cutoffs.length;
    await waitFile(stem + ".bin");
    await fs.writeFile(path.join(root,scene,stem + ".json"),JSON.stringify(start.mask));
    await fs.writeFile(path.join(sceneDir,"mask.json"),JSON.stringify(start.mask,null,2));
    console.log(scene,"mask ready",start.mask.summary.earlyTermination.map(v=>v.requiredSplats));
  }
  const measurements = [];
  for(const value of prepareOnly ? [] : ["off","identity",...(cutoffs.length ? cutoffs : ["50","60","70","80","85","90","95","97.5","99","99.5","99.9"]),"off"]) {
    const saveEyes = value !== "identity" && !(value==="off" && measurements.length);
    const row = await page.evaluate(([v,s])=>window.compareCompact(v,s),[value,saveEyes]);
    if(saveEyes) await Promise.all([0,1].map(i=>waitFile(scene+"-"+value+"-eye"+i+".png")));
    measurements.push(row);
    await fs.writeFile(path.join(sceneDir,"images.json"),JSON.stringify(measurements,null,2));
    console.log(scene,value,row.submitted,row.eyes.map(e=>({max:e.max,over8:e.over8})));
  }
} finally {await browser.close();}
