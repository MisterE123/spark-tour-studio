// What a check prints when a visitor page's Enter tour does not become usable: instead of Playwright's bare
// "waiting for element to be visible, enabled and stable", the state the page and the browser were in.
//
// Enter tour waits for the viewer start (src/ui.tsx Stage), which ends in the viewer or the error with "Retry 3D
// viewer" within START_LIMITS.viewer. Playwright's click first waits for the button to be stable, which it measures
// over animation frames: a page that draws no frames, or whose main thread is held, never passes that, whatever the
// button's state. So the button's state is polled here on a timer, and the dump says which of these it was: the start
// still under way (window.__viewerStart names its last step), the start's error, a page that runs script but draws no
// frames, or a page that runs no script at all; and whether a fresh page of the same browser still draws.
import fs from 'node:fs/promises';
import path from 'node:path';

const pages=new WeakMap();
/** Keep each page's console messages and page errors from its first moment, for the dump. */
export function watchPage(page){
 if(pages.has(page))return pages.get(page);
 const log=[],started=Date.now(),note=text=>{log.push(((Date.now()-started)/1000).toFixed(1)+'s '+text);if(log.length>300)log.shift();};
 page.on('console',message=>note(message.type()+': '+message.text()));
 page.on('pageerror',error=>note('pageerror: '+error.message));
 page.on('crash',()=>note('page crashed'));
 page.on('close',()=>note('page closed'));
 pages.set(page,log);
 return log;
}
/** Watch every page the browser opens from now on (browser.newContext and browser.newPage). */
export function watchBrowser(browser){
 const newContext=browser.newContext.bind(browser);
 browser.newContext=async(...rest)=>{const context=await newContext(...rest);context.on('page',watchPage);return context;};
 const newPage=browser.newPage.bind(browser);
 // browser.newPage may be wrapped already (scripts/test-renderer.mjs); keep its behaviour and watch the page it gives.
 browser.newPage=async(...rest)=>{const page=await newPage(...rest);watchPage(page);return page;};
 return browser;
}

const settle=(work,ms,fallback)=>Promise.race([work.catch(error=>'failed: '+(error?.message||error).toString().split('\n')[0]),new Promise(resolve=>setTimeout(()=>resolve(fallback),ms))]);

/** Everything known about a page whose Enter tour is not usable; never throws, never waits more than about 40 s. */
export async function viewerStartDump(page,{label='viewer',output,browser}={}){
 const lines=[`--- viewer start dump: ${label} ---`];
 const script=await settle(page.evaluate(()=>performance.now()),5000,'NO ANSWER in 5 s (the main thread is held)');
 lines.push('page script: '+(typeof script==='number'?'runs (page time '+Math.round(script)+' ms)':script));
 const frame=await settle(page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>resolve('drawn')))),5000,'NO animation frame in 5 s');
 lines.push('animation frames: '+frame);
 const state=await settle(page.evaluate(()=>{
  const button=[...document.querySelectorAll('button')].find(b=>/Enter tour/.test(b.textContent||''));
  return {
   enterTour:button?(button.disabled?'disabled':'enabled'):'missing',
   status:document.querySelector('.viewer-startup-status')?.textContent||'',
   error:document.querySelector('#viewer-startup-error')?.textContent||'',
   stage:document.querySelector('.stage-startup')?.textContent||'',
   visibility:document.visibilityState,focus:document.hasFocus(),
   canvases:[...document.querySelectorAll('canvas')].map(c=>c.width+'x'+c.height),
   runtime:window.tourRuntime?{ready:!!window.tourRuntime.ready,renderer:window.tourRuntime.renderer?.backend?.isWebGPUBackend?'WebGPU':'WebGL 2'}:null,
   start:window.__viewerStart||[],
  };
 }),5000,null);
 if(state&&typeof state==='object'){
  lines.push(`Enter tour: ${state.enterTour}; status: "${state.status}"; error: "${state.error}"; stage: "${state.stage}"; visibility: ${state.visibility}; focus: ${state.focus}; canvases: ${state.canvases.join(', ')||'none'}; runtime: ${JSON.stringify(state.runtime)}`);
  lines.push('start steps (window.__viewerStart, page ms):');
  for(const note of state.start)lines.push(`  ${String(note.ms).padStart(7)} ${note.step}${note.detail!==undefined?' — '+note.detail:''}`);
  if(!state.start.length)lines.push('  none recorded');
 }else lines.push('page state: '+state);
 lines.push('aria snapshot:\n'+await settle(page.locator('body').ariaSnapshot({timeout:5000}),6000,'NO ANSWER'));
 if(output)lines.push('screenshot: '+await settle(page.screenshot({path:path.join(output,label.replace(/[^\w.-]+/g,'-')+'-stuck.png'),timeout:8000}).then(()=>'saved'),9000,'NO ANSWER'));
 if(browser){
  // A fresh page of the same browser: does it still run script and draw? (Is it this page, or the browser's GPU?)
  const probe=await settle((async()=>{
   const context=await browser.newContext();
   try{const fresh=await context.newPage();await fresh.setContent('<p>probe</p>');return await settle(fresh.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>resolve('draws')))),5000,'runs script, NO animation frame in 5 s');}
   finally{await context.close().catch(()=>{});}
  })(),10000,'NO ANSWER in 10 s');
  lines.push('a fresh page of this browser: '+probe);
  if(browser.newBrowserCDPSession){
   const processes=await settle((async()=>{
    const cdp=await browser.newBrowserCDPSession();
    try{const {processInfo}=await cdp.send('SystemInfo.getProcessInfo');return processInfo.map(p=>`${p.type}#${p.id} cpu ${p.cpuTime.toFixed(1)} s`).join('; ');}finally{await cdp.detach().catch(()=>{});}
   })(),5000,'NO ANSWER');
   lines.push('browser processes: '+processes);
  }
 }
 lines.push('console and page errors (seconds since the page opened):');
 for(const line of (pages.get(page)||['(page not watched)']).slice(-80))lines.push('  '+line);
 lines.push('--- end of dump ---');
 const text=lines.join('\n');
 console.log(text);
 if(output)await fs.writeFile(path.join(output,label.replace(/[^\w.-]+/g,'-')+'-stuck.txt'),text).catch(()=>{});
 return text;
}

/**
 * Click Enter tour once the viewer has started. The button's state is polled on a timer, not on animation frames, so
 * a page that draws nothing is told apart from a start that has not ended; on any failure the dump is printed and the
 * error names what was seen.
 */
export async function enterTour(page,{timeout=120000,label='viewer',output,browser}={}){
 const button=page.getByRole('button',{name:'Enter tour',exact:true});
 let stage='waiting for Enter tour to be enabled or the start error';
 try{
  await page.waitForFunction(()=>{
   const enter=[...document.querySelectorAll('button')].find(b=>/Enter tour/.test(b.textContent||''));
   return enter&&!enter.disabled||!!document.querySelector('#viewer-startup-error');
  },null,{timeout,polling:250});
  if(await page.locator('#viewer-startup-error').count())throw new Error('the viewer start ended in its error: '+await page.locator('#viewer-startup-error').textContent());
  stage='clicking the enabled Enter tour';
  await button.click({timeout:30000});
 }catch(error){
  const dump=await viewerStartDump(page,{label,output,browser});
  const short=dump.split('\n').filter(line=>/^(page script|animation frames|Enter tour|a fresh page)/.test(line)).join('; ');
  throw new Error(`${label}: Enter tour could not be used (${stage}): ${(error?.message||String(error)).split('\n')[0]}. ${short}`);
 }
}
