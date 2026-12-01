// Run only on a stationary test headset. The no-splats phase hides the scan.
// node scripts/quest-workload-check.mjs <loopback CDP port> <tour origin>
import {chromium} from 'playwright';
import fs from 'node:fs/promises';
import path from 'node:path';
import {installQuestPoseProbe} from './quest-pose-probe.mjs';

const [port, origin] = process.argv.slice(2);
if (!/^\d+$/.test(port) || !origin) throw Error('Specify the forwarded browser port and tour origin');
const folder = path.resolve('test-output', 'quest-workload-' + Date.now());
await fs.mkdir(folder, {recursive:true});
const browser = await chromium.connectOverCDP('http://127.0.0.1:' + port);
try {
 const page = browser.contexts().flatMap(context => context.pages()).find(page => new URL(page.url()).origin === origin);
 if (!page) throw Error('No matching tour');
 await page.evaluate('window.__workloadPose = (' + installQuestPoseProbe.toString() + ')(window.tourRuntime, 1200); void 0');
 try {
  const phases = process.argv.includes('--shaders')
   ? ['baseline','skip-raster','half-viewport-worker','half-viewport-cheap','restored']
   : process.argv.includes('--viewport')
   ? ['baseline', 'half-viewport', 'quarter-viewport', 'restored']
   : ['baseline', 'limited-radius', 'no-splats', 'restored'];
  for (const phase of phases) {
   const result = await page.evaluate(async phase => {
    const r = window.tourRuntime, xr = r.renderer.xr, session = xr.getSession();
    if (session?.visibilityState !== 'visible') throw Error('Requires a visible immersive session');
    const node = r.backend.node, visible = node.visible, original = xr._getWebGPUViewData;
    const saved = [], start = performance.now(), timeOrigin = performance.timeOrigin;
    const params = node.objectParams, radius = params.maxPixelRadius;
    const target = xr._xrRenderTarget, rect = target.viewport.clone();
    const viewportScale = phase.startsWith('half-viewport') ? .5 : phase === 'quarter-viewport' ? .25 : 1;
    const draw = node.onBeforeRender, sortMode = node.sortMode, degree = params.maxShDegree, small = params.minPixelRadius;
    let acquired = 0, sizes;
    xr._getWebGPUViewData = function(views) {
     if (viewportScale !== 1 || phase === 'restored')
      for (const view of views) view.requestViewportScale?.(viewportScale);
     const data = original.call(this, views);
     const a = data.viewports[0];
     if (a && data.viewports.every(b => a.x===b.x && a.y===b.y && a.width===b.width && a.height===b.height))
      target.viewport.set(a.x,a.y,a.width,a.height);
     acquired++;
     sizes = data.viewports.map(v => [v.width, v.height]);
     return data;
    };
    try {
     if (phase === 'no-splats') node.visible = false;
     if (phase === 'limited-radius') params.maxPixelRadius = 16;
     if (phase === 'skip-raster') node.onBeforeRender = function(...args) {
      draw.apply(this,args);
      this.geometry.instanceCount=0;
     };
     if (phase === 'half-viewport-worker') node.sortMode = 'cpu';
     if (phase === 'half-viewport-cheap') {
      params.maxShDegree = 0;
      params.minPixelRadius = 1;
     }
     for (let i = 0; i < 10; i++) {
      await new Promise(resolve => setTimeout(resolve, 1000));
      if (session !== xr.getSession() || session.visibilityState !== 'visible') throw Error('XR visibility changed during ' + phase);
      saved.push({at:Date.now(), acquired, sizes, shown:r.backend.stats.shown, budget:r.backend.settings.selectedSplatBudget, loading:r.backend.stats.loading});
     }
     const frames = window.__workloadPose.snapshot().frames.filter(f => f.timeMs >= start);
     if (!acquired || !frames.length) throw Error('No WebGPU stereo frames in ' + phase);
     return {phase, startEpochMs:timeOrigin + start, saved, frames};
    } finally {
     node.visible = visible;
     params.maxPixelRadius = radius;
     params.maxShDegree = degree;
     params.minPixelRadius = small;
     node.sortMode = sortMode;
     node.onBeforeRender = draw;
     target.viewport.copy(rect);
     xr._getWebGPUViewData = original;
    }
   }, phase);
   await fs.writeFile(path.join(folder, phase + '.json'), JSON.stringify(result));
   console.log(phase, JSON.stringify(result.saved.at(-1)), folder);
  }
 } finally {
  await page.evaluate(() => {window.__workloadPose?.uninstall(); delete window.__workloadPose;});
 }
} finally {await browser.close();}
