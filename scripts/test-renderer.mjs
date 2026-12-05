// The renderer a viewer check runs on, chosen by SPARK_TEST_RENDERER:
//  webgpu  software WebGPU (SwiftShader; WARP's Direct3D on Windows), as a desktop browser with WebGPU;
//  webgl2  WebGL 2 with no WebGPU offered to the page, as a phone or browser without WebGPU.
// Unset keeps each check's own flags, so the browser picks (most Linux browsers offer no WebGPU without a flag).
// A check that uses this states the renderer it got, and fails if it is not the one asked for.
import assert from 'node:assert/strict';

export const testRenderer=process.env.SPARK_TEST_RENDERER||'';
if(testRenderer&&!['webgpu','webgl2'].includes(testRenderer))throw new Error('SPARK_TEST_RENDERER is webgpu or webgl2, not '+testRenderer);

export function rendererArgs(args=[],renderer=testRenderer){
 if(renderer==='webgpu'){
  const base=process.platform==='win32'?args.filter(arg=>!arg.startsWith('--use-angle=')):args;
  return [...new Set([...base,'--enable-unsafe-webgpu','--enable-unsafe-swiftshader','--use-webgpu-adapter=swiftshader',...(process.platform==='win32'?['--use-angle=d3d11-warp']:process.platform==='linux'?['--enable-features=Vulkan']:[])])];
 }
 if(renderer==='webgl2')return [...new Set([...args.filter(arg=>arg!=='--enable-unsafe-webgpu'&&!arg.startsWith('--use-webgpu-adapter=')),'--enable-webgl','--enable-unsafe-swiftshader'])];
 return args;
}

// The page sees no navigator.gpu: the viewer starts WebGL 2 at once, as on a device without WebGPU.
function hideWebGPU(){Object.defineProperty(Navigator.prototype,'gpu',{configurable:true,get:()=>undefined});}

/** chromium.launch with the chosen renderer: every context and page of the browser gets it. */
export async function launchWithRenderer(chromium,options={},renderer=testRenderer){
 const browser=await chromium.launch({...options,args:rendererArgs(options.args,renderer)});
 if(renderer!=='webgl2')return browser;
 const newContext=browser.newContext.bind(browser);
 browser.newContext=async(...rest)=>{const context=await newContext(...rest);await context.addInitScript(hideWebGPU);return context;};
 // browser.newPage makes its own context, which the wrapped newContext above does not see.
 browser.newPage=async(...rest)=>{const context=await browser.newContext(...rest),page=await context.newPage();page.on('close',()=>context.close().catch(()=>{}));return page;};
 return browser;
}

// From window.tourRuntime where the page exposes it (?diagnostics=1), otherwise from the viewer's canvas: a canvas
// that already has a WebGPU context answers null when asked for WebGL 2, and one with WebGL 2 returns that context.
export const rendererOf=page=>page.evaluate(()=>{
 const backend=window.tourRuntime?.renderer?.backend;if(backend)return backend.isWebGPUBackend?'WebGPU':'WebGL 2';
 const canvas=[...document.querySelectorAll('canvas')].sort((a,b)=>b.width*b.height-a.width*a.height)[0];
 return !canvas?'no viewer':canvas.getContext('webgl2')?'WebGL 2':'WebGPU';
});

/** Print the renderer the page's viewer runs on, and fail if a renderer was asked for and this is another. */
export async function checkRenderer(page,label='viewer',renderer=testRenderer){
 const got=await rendererOf(page);
 console.log(`Renderer (${label}): ${got}`);
 if(renderer)assert.equal(got,renderer==='webgpu'?'WebGPU':'WebGL 2',`the ${label} runs on the renderer asked for (SPARK_TEST_RENDERER=${renderer})`);
 return got;
}
