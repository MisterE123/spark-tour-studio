import type { RenderTarget } from 'three';
import type { WebGPURenderer } from 'three/webgpu';

interface RendererOutputPass {
  _callDepth?: number;
  _renderOutput?: (source: RenderTarget) => void;
}

/** Present the linear scene and overlay together on Three's WebGPU XR target. */
export function renderRadixXRFrame(renderer: WebGPURenderer, draw: () => void): void {
  const backend = renderer.backend as { isWebGPUBackend?: boolean };
  if (!backend.isWebGPUBackend || !renderer.xr.isPresenting) {
    draw();
    return;
  }

  const output = renderer.getOutputRenderTarget();
  const internals = renderer as unknown as RendererOutputPass;
  const renderOutput = internals._renderOutput;
  // Three invokes _renderOutput after restoring the render target and
  // decrementing _callDepth. Defer only outputs from top-level XR renders.
  if (!output || !renderOutput || internals._callDepth !== -1) {
    draw();
    return;
  }

  const hadOwnOutputPass = Object.hasOwn(internals, '_renderOutput');
  let pending: RenderTarget | undefined;
  internals._renderOutput = source => {
    if (internals._callDepth === -1 && renderer.getRenderTarget() === output && renderer.getOutputRenderTarget() === output) {
      // Both scene draws use the same linear target. The fullscreen output
      // passes would each overwrite both eyes of the XR projection texture.
      pending = source;
      return;
    }
    renderOutput.call(renderer, source);
  };

  try {
    draw();
  } finally {
    if (hadOwnOutputPass) internals._renderOutput = renderOutput;
    else delete internals._renderOutput;
  }

  if (pending && renderer.getRenderTarget() === output && renderer.getOutputRenderTarget() === output) {
    renderOutput.call(renderer, pending);
  }
}
