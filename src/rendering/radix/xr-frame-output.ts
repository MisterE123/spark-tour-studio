import type { ArrayCamera, RenderTarget } from 'three';
import type RenderContext from 'three/src/renderers/common/RenderContext.js';
import type { WebGPURenderer } from 'three/webgpu';

interface RendererOutputPass {
  _callDepth?: number;
  _frameBufferTargets?: WeakMap<RenderTarget, RenderTarget>;
  _renderOutput?: (source: RenderTarget) => void;
}

type XRRenderContext = RenderContext & {
  fullscreenPass: boolean;
  viewportValue: { minDepth: number; maxDepth: number };
};

interface WebGPUEyePasses {
  beginRender: (context: XRRenderContext) => void;
  finishRender: (context: XRRenderContext) => void;
  get: (context: XRRenderContext) => {
    encoder?: GPUCommandEncoder;
    layerDescriptors?: GPURenderPassDescriptor[];
  };
}

const asymmetricViewports = new WeakMap<RenderTarget, readonly XRViewport[]>();

export function setAsymmetricWebGPUXRViewports(target: RenderTarget, viewports?: readonly XRViewport[]) {
  if (viewports) asymmetricViewports.set(target, viewports);
  else asymmetricViewports.delete(target);
}

function applyEyeViewports(backend: WebGPUEyePasses, output: RenderTarget, internals: RendererOutputPass, viewports: readonly XRViewport[]) {
  const { beginRender, finishRender } = backend;
  const hadOwnBegin = Object.hasOwn(backend, 'beginRender');
  const hadOwnFinish = Object.hasOwn(backend, 'finishRender');

  backend.beginRender = context => {
    // Three's output quad samples the array texture with full-target screen
    // coordinates. Its per-layer viewport must match the scene pass.
    const rect = context.renderTarget === output && context.fullscreenPass ? viewports[context.activeCubeFace] : undefined;
    if (rect) {
      context.viewportValue.set(rect.x, rect.y, rect.width, rect.height);
      context.viewport = true;
    }
    beginRender.call(backend, context);
  };

  backend.finishRender = context => {
    const target = context.renderTarget;
    const linear = internals._frameBufferTargets?.get(output);
    if ((target !== output && target !== linear) || !(context.camera as ArrayCamera | null)?.isArrayCamera) {
      finishRender.call(backend, context);
      return;
    }

    const { encoder, layerDescriptors } = backend.get(context);
    if (!encoder || layerDescriptors?.length !== viewports.length) {
      finishRender.call(backend, context);
      return;
    }

    // A GPU render bundle has no viewport command. Three opens an ordinary
    // render pass per eye to execute the bundles, which can set the viewport
    // without rerunning projection, sorting, scene traversal, or the overlay.
    const beginPass = encoder.beginRenderPass;
    const hadOwnBeginPass = Object.hasOwn(encoder, 'beginRenderPass');
    const sharedViewport = context.viewport;
    const { minDepth, maxDepth } = context.viewportValue;
    encoder.beginRenderPass = descriptor => {
      const pass = beginPass.call(encoder, descriptor);
      const rect = viewports[layerDescriptors.indexOf(descriptor)];
      if (rect) pass.setViewport(rect.x, rect.y, rect.width, rect.height, minDepth, maxDepth);
      return pass;
    };
    try {
      context.viewport = false;
      finishRender.call(backend, context);
    } finally {
      context.viewport = sharedViewport;
      if (hadOwnBeginPass) encoder.beginRenderPass = beginPass;
      else Reflect.deleteProperty(encoder, 'beginRenderPass');
    }
  };

  return () => {
    if (hadOwnBegin) backend.beginRender = beginRender;
    else Reflect.deleteProperty(backend, 'beginRender');
    if (hadOwnFinish) backend.finishRender = finishRender;
    else Reflect.deleteProperty(backend, 'finishRender');
  };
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

  const viewports = asymmetricViewports.get(output);
  const restoreEyePasses = viewports && applyEyeViewports(renderer.backend as unknown as WebGPUEyePasses, output, internals, viewports);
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
    try {
      draw();
    } finally {
      if (hadOwnOutputPass) internals._renderOutput = renderOutput;
      else delete internals._renderOutput;
    }

    if (pending && renderer.getRenderTarget() === output && renderer.getOutputRenderTarget() === output) {
      renderOutput.call(renderer, pending);
    }
  } finally {
    restoreEyePasses?.();
  }
}
