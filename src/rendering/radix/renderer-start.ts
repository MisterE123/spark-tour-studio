// Starting the renderer must always settle: a WebGPU renderer, else the WebGL 2 fallback, else an error the viewer
// shows with "Retry 3D viewer" — never an endless "Preparing 3D viewer…".
//
// Every browser call the start awaits can stay pending forever. On Windows (Chrome and Edge, a second page of the same
// browser starting while the first holds a GPU context) navigator.gpu.requestAdapter() answered null ("No available
// adapters") and the next requestAdapter() call, the one three.js makes inside WebGPURenderer.init() before it falls
// back to WebGL, never answered. So the adapter is asked for once, here, with a time limit; no adapter (null, an
// error or no answer) starts WebGL directly, and no later call asks the GPU again. The XR capability query and the
// WebGPU renderer's own start get time limits too, each leading to the next fallback.
// This file imports nothing, so the tests load it with Node's type stripping.

/** How long each step may take before the start gives up on it and takes the fallback (milliseconds). */
export const START_LIMITS = {xrQuery: 3000, adapter: 8000, webgpuRenderer: 15000, viewer: 45000};
// `viewer` bounds the whole start as the viewer awaits it (src/ui.tsx Stage: loading the runtime's code, the steps
// above and the runtime itself), so a wait nobody has found yet still ends in "Retry 3D viewer". It is longer than the
// steps together (26 s), so it only ends a start that would otherwise not end.

export type StartNote = {step: string; ms: number; detail?: string};
/**
 * Records how far the viewer start got, as window.__viewerStart: steps with the page time (ms) they were reached at,
 * newest last, at most 64. It only records; checks and bug reports read it to tell a start that stopped in one step
 * from one that ended in an error.
 */
export function noteStart(step: string, detail?: string): void {
  if (typeof performance === 'undefined') return;
  const page = globalThis as {__viewerStart?: StartNote[]};
  const notes = page.__viewerStart ??= [];
  notes.push({step, ms: Math.round(performance.now()), ...(detail === undefined ? {} : {detail})});
  if (notes.length > 64) notes.shift();
}

export class StartTimeout extends Error {
  readonly step: string;
  readonly ms: number;
  constructor(step: string, ms: number) {
    super(`${step} did not answer within ${Math.round(ms / 1000)} s.`);
    this.step = step;
    this.ms = ms;
    this.name = 'StartTimeout';
  }
}

/**
 * `work`'s outcome, or a StartTimeout rejection after `ms`. A result that arrives after the limit is handed to `late`
 * (to dispose a renderer nobody will use); a late rejection is swallowed.
 */
export function within<T>(work: Promise<T>, ms: number, step: string, late?: (value: T) => void): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    let done = false;
    const timer = setTimeout(() => { if (done) return; done = true; reject(new StartTimeout(step, ms)); }, ms);
    work.then(value => {
      if (done) { late?.(value); return; }
      done = true; clearTimeout(timer); resolve(value);
    }, error => {
      if (done) return;
      done = true; clearTimeout(timer); reject(error);
    });
  });
}

type XRQuery = {isSessionSupported(mode: string): Promise<boolean>};
type GPUQuery = {requestAdapter(options?: Record<string, unknown>): Promise<unknown>};

/** Whether an immersive-vr session is supported; false when the query fails or does not answer in time. */
export async function immersiveVRSupported(xr: XRQuery | undefined, ms = START_LIMITS.xrQuery): Promise<boolean> {
  if (!xr) return false;
  try { return await within(Promise.resolve().then(() => xr.isSessionSupported('immersive-vr')), ms, 'The XR capability query'); } catch { return false; }
}

/** Whether a WebGPU adapter is available; false when there is none, the request fails or it does not answer in time. */
export async function webgpuAdapterAvailable(gpu: GPUQuery | undefined, xrCompatible: boolean, ms = START_LIMITS.adapter): Promise<boolean> {
  if (!gpu) return false;
  try { return !!await within(Promise.resolve().then(() => gpu.requestAdapter({featureLevel: 'compatibility', xrCompatible})), ms, 'The WebGPU adapter request'); } catch { return false; }
}
