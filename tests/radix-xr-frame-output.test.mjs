import assert from 'node:assert/strict';
import test from 'node:test';
import { renderRadixXRFrame } from '../src/rendering/radix/xr-frame-output.ts';

class Renderer {
  backend = { isWebGPUBackend: true };
  xr = { isPresenting: true };
  _callDepth = -1;
  output = { name: 'headset' };
  target = this.output;
  linear = { name: 'linear' };
  calls = [];

  getOutputRenderTarget() { return this.output; }
  getRenderTarget() { return this.target; }
  _renderOutput(source) { this.calls.push(`output ${source.name} to ${this.target.name}`); }

  draw(name, source = this.linear) {
    this.calls.push(`draw ${name}`);
    this._renderOutput(source);
  }
}

test('WebGPU XR presents the scene and overlay with one output transform', () => {
  const renderer = new Renderer();
  const original = renderer._renderOutput;

  renderRadixXRFrame(renderer, () => {
    renderer.draw('scene');
    renderer._callDepth = 0;
    renderer.draw('nested', { name: 'nested linear' });
    renderer._callDepth = -1;
    renderer.target = { name: 'offscreen' };
    renderer.draw('offscreen', { name: 'work' });
    renderer.target = renderer.output;
    renderer.draw('overlay');
  });

  assert.deepEqual(renderer.calls, [
    'draw scene', 'draw nested', 'output nested linear to headset', 'draw offscreen',
    'output work to offscreen', 'draw overlay', 'output linear to headset',
  ]);
  assert.equal(renderer._renderOutput, original);
  assert.equal(Object.hasOwn(renderer, '_renderOutput'), false);
});

test('desktop WebGPU and XR WebGL retain their usual output behavior', () => {
  for (const path of ['desktop', 'webgl-xr']) {
    const renderer = new Renderer();
    renderer.xr.isPresenting = path !== 'desktop';
    renderer.backend.isWebGPUBackend = path !== 'webgl-xr';

    renderRadixXRFrame(renderer, () => {
      renderer.draw('scene');
      renderer.draw('overlay');
    });

    assert.deepEqual(renderer.calls, [
      'draw scene', 'output linear to headset', 'draw overlay', 'output linear to headset',
    ], path);
  }
});

test('a failed XR draw restores an existing output hook before the next render', () => {
  const renderer = new Renderer();
  const original = renderer._renderOutput.bind(renderer);
  renderer._renderOutput = original;

  assert.throws(() => renderRadixXRFrame(renderer, () => {
    renderer.draw('scene');
    throw new Error('overlay failed');
  }), /overlay failed/);
  assert.equal(renderer._renderOutput, original);

  renderRadixXRFrame(renderer, () => renderer.draw('next scene'));
  assert.deepEqual(renderer.calls, ['draw scene', 'draw next scene', 'output linear to headset']);
});
