import {Vector2, Vector4, type Camera, type DataArrayTexture} from 'three';
import type {WebGPURenderer} from 'three/webgpu';
import type {GpuArrays, SplatCollection, SplatRenderer} from '../vendor/radix.module.js';
import {captureVisibilityEyes, GpuVisibilitySnapshot} from './gpu-visibility-snapshot.js';
import {visibilityShader} from './gpu-visibility-shader.js';

export {GpuVisibilitySnapshot, type GpuLeafEvidence} from './gpu-visibility-snapshot.js';

const WIDTH = 96;
const HEIGHT = 64;
const CELLS = WIDTH * HEIGHT;
const BANDS = 64;
const BAND_BYTES = 16;
const GROUP_SIZE = 64;
const MAX_SPLATS = 96_000;
const MAX_FOOTPRINT_CELLS = 288_000;
const MIN_INTERVAL = 125;
const MAX_INTERVAL = 1500;

interface NativeBackend {
  isWebGPUBackend?: boolean;
  device?: GPUDevice;
  get(texture: DataArrayTexture): {texture?: GPUTexture};
}

interface VisibilityOptions {
  maxTravel?: number;
  maxAngleDegrees?: number;
}

interface Resources {
  accumulate: GPUComputePipeline;
  resolve: GPUComputePipeline;
  params: GPUBuffer;
  bands: GPUBuffer;
  output: GPUBuffer;
  read: GPUBuffer;
  resolveGroup: GPUBindGroup;
}

// Native WebGPU borrows the finished EWA textures. The estimate has no
// effect on render order, camera preparation, or the resources Radix owns.
export class GpuVisibility {
  private resources?: Resources;
  private initializing = false;
  private disabled = false;
  private inFlight = false;
  private epoch = 0;
  private startedAt = -Infinity;
  private interval = MIN_INTERVAL;
  private latest?: GpuVisibilitySnapshot;
  private latestCollection?: SplatCollection;
  private cutoff = .9;
  private readonly words = new Uint32Array(12);
  private readonly floats = new Float32Array(this.words.buffer);
  private readonly size = new Vector2();
  private readonly fullSize = new Vector2();
  private readonly viewport = new Vector4();
  private readonly maxTravel: number;
  private readonly maxAngleDegrees: number;
  sampleMs = 0;

  private constructor(private readonly renderer: WebGPURenderer, private readonly backend: NativeBackend, private readonly device: GPUDevice, options: VisibilityOptions) {
    this.maxTravel = options.maxTravel ?? .00025;
    this.maxAngleDegrees = options.maxAngleDegrees ?? .02;
  }

  static create(renderer: WebGPURenderer, options: VisibilityOptions = {}) {
    const backend = renderer.backend as unknown as NativeBackend;
    return backend.isWebGPUBackend && backend.device ? new GpuVisibility(renderer, backend, backend.device, options) : undefined;
  }

  get pending() { return this.inFlight; }

  current(eyes: readonly Camera[], scope: object) {
    const snapshot = this.latest;
    return snapshot?.matches(eyes, scope, this.maxTravel, this.maxAngleDegrees) ? snapshot : undefined;
  }

  invalidate() {
    this.latest = undefined;
    this.latestCollection = undefined;
    this.epoch++;
  }

  dispose() {
    this.disabled = true;
    this.invalidate();
    const resources = this.resources;
    this.resources = undefined;
    if (resources) for (const buffer of [resources.params, resources.bands, resources.output, resources.read]) buffer.destroy();
  }

  // Call after a verified draw of this node and views, while its projection
  // textures still belong to this exact draw. Change the scope when the
  // reference collection or asset transform changes. `renderSize` is useful
  // if a custom target has already switched by the time the draw returns.
  request(node: SplatRenderer, eyes: readonly Camera[], scope: object, now: number, cutoff = .9, renderSize?: {x: number; y: number}) {
    if (this.disabled || this.inFlight || now < this.startedAt + this.interval || node.method !== 'ewa' ||
      node.sortMode !== 'gpu' || node.geometry.instanceCount < 1 || eyes.length < 1 || eyes.length > 2) return false;
    cutoff = Number.isFinite(cutoff) ? Math.max(.6, Math.min(.995, cutoff)) : .9;
    const collection = node.view?.collection ?? node.collection;
    if (collection === this.latestCollection && cutoff === this.cutoff && this.latest?.matches(eyes, scope, 0, 0)) return false;
    const resources = this.resources;
    if (!resources) {
      if (!this.initializing) {
        this.initializing = true;
        void this.initialize();
      }
      return false;
    }

    // These fields are runtime-private to the vendored Radix revision. A
    // changed layout disables sampling, leaving the pager's prior ranking.
    const projected = (node as unknown as {projected?: {eyes: number; arrays: GpuArrays}}).projected;
    const bundle = projected?.arrays.bundles.projected;
    const count = projected?.arrays.count ?? 0;
    if (projected?.eyes !== eyes.length || bundle?.def.packing !== 1 || count === 0 || count !== collection.count) return false;
    const channels = bundle.channels;
    if (channels.w0?.format !== 'uint32x4' || (eyes.length === 2 && channels.w1?.format !== 'uint32x4')) return false;
    const left = this.texture(channels.w0.texture);
    const right = eyes.length === 1 ? left : this.texture(channels.w1.texture);
    if (!left || !right || left.width !== right.width || left.height !== right.height || left.depthOrArrayLayers !== right.depthOrArrayLayers) return false;

    const poses = captureVisibilityEyes(eyes);
    if (!poses) return false;
    const size = renderSize ?? this.renderSize(eyes);
    const {maxStdDev, minAlpha, falloff} = node.settingsOf(node.view).params;
    if (!(size.x > 0 && size.y > 0 && maxStdDev > 0 && falloff >= 0 && falloff <= 1)) return false;
    const stride = Math.ceil(count / MAX_SPLATS);
    const samples = Math.ceil(count / stride);
    const groups = Math.ceil(samples / GROUP_SIZE);
    this.words.set([WIDTH, HEIGHT, count, stride]);
    this.floats.set([size.x, size.y, maxStdDev, minAlpha, falloff], 4);
    this.words[9] = Math.ceil(-Math.log(1-cutoff) * 256);
    this.words[10] = Math.min(64, Math.floor(MAX_FOOTPRINT_CELLS / samples));
    const byteLength = eyes.length * CELLS * Uint32Array.BYTES_PER_ELEMENT;

    this.inFlight = true;
    this.startedAt = now;
    const began = performance.now();
    const epoch = this.epoch;
    const device = this.device;
    device.pushErrorScope('validation');
    let submitted = false;
    try {
      const accumulateGroup = device.createBindGroup({layout: resources.accumulate.getBindGroupLayout(0), entries: [
        {binding: 0, resource: {buffer: resources.params}},
        {binding: 1, resource: left.createView({dimension: '2d-array'})},
        {binding: 2, resource: right.createView({dimension: '2d-array'})},
        {binding: 3, resource: {buffer: resources.bands}},
      ]});
      device.queue.writeBuffer(resources.params, 0, this.words);
      const encoder = device.createCommandEncoder({label: 'Splat visibility'});
      encoder.clearBuffer(resources.bands, 0, eyes.length * CELLS * BANDS * BAND_BYTES);
      const pass = encoder.beginComputePass();
      pass.setPipeline(resources.accumulate);
      pass.setBindGroup(0, accumulateGroup);
      pass.dispatchWorkgroups(groups, 1, eyes.length);
      pass.setPipeline(resources.resolve);
      pass.setBindGroup(0, resources.resolveGroup);
      pass.dispatchWorkgroups(Math.ceil(CELLS / GROUP_SIZE), 1, eyes.length);
      pass.end();
      encoder.copyBufferToBuffer(resources.output, 0, resources.read, 0, byteLength);
      device.queue.submit([encoder.finish()]);
      submitted = true;
    } catch {
      // A lost or replaced device leaves the existing pager priority in use.
    } finally {
      const validation = device.popErrorScope();
      if (submitted) {
        void this.readResult(resources.read, validation, byteLength, poses, scope, collection, now, cutoff, began, epoch);
      } else {
        void validation.catch(() => {});
        this.inFlight = false;
        this.dispose();
      }
    }
    return submitted;
  }

  private async initialize() {
    const device = this.device;
    const buffers: GPUBuffer[] = [];
    try {
      const module = device.createShaderModule({label: 'Splat visibility', code: visibilityShader});
      const [accumulate, resolve] = await Promise.all([
        device.createComputePipelineAsync({layout: 'auto', compute: {module, entryPoint: 'accumulate'}}),
        device.createComputePipelineAsync({layout: 'auto', compute: {module, entryPoint: 'resolve'}}),
      ]);
      if (this.disabled) return;
      const buffer = (label: string, size: number, usage: number) => {
        const result = device.createBuffer({label, size, usage});
        buffers.push(result);
        return result;
      };
      const params = buffer('Visibility parameters', this.words.byteLength, GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST);
      const bands = buffer('Visibility depth bands', 2 * CELLS * BANDS * BAND_BYTES, GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST);
      const output = buffer('Visibility tiles', 8 * CELLS, GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC);
      const read = buffer('Visibility readback', output.size, GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST);
      const resolveGroup = device.createBindGroup({layout: resolve.getBindGroupLayout(0), entries: [
        {binding: 0, resource: {buffer: params}},
        {binding: 3, resource: {buffer: bands}},
        {binding: 4, resource: {buffer: output}},
      ]});
      this.resources = {accumulate, resolve, params, bands, output, read, resolveGroup};
    } catch {
      for (const buffer of buffers) buffer.destroy();
      this.dispose();
    }
  }

  private async readResult(read: GPUBuffer, validation: Promise<GPUError | null>, bytes: number,
    poses: NonNullable<ReturnType<typeof captureVisibilityEyes>>, scope: object, collection: SplatCollection, now: number, cutoff: number, began: number, epoch: number) {
    try {
      const [error] = await Promise.all([validation, read.mapAsync(GPUMapMode.READ, 0, bytes)]);
      if (error) { this.dispose(); return; }
      this.sampleMs = performance.now() - began;
      this.interval = Math.min(MAX_INTERVAL, Math.max(MIN_INTERVAL, 4 * this.sampleMs));
      if (this.disabled || epoch !== this.epoch) return;
      const packed = new Uint32Array(read.getMappedRange(0, bytes));
      this.latest = new GpuVisibilitySnapshot(poses, scope, now, WIDTH, HEIGHT, packed);
      this.latestCollection = collection;
      this.cutoff = cutoff;
    } catch {
      this.dispose();
    } finally {
      if (read.mapState === 'mapped') read.unmap();
      this.inFlight = false;
    }
  }

  private texture(texture: DataArrayTexture) {
    const gpu = this.backend.get(texture).texture;
    return gpu?.format === 'rgba32uint' && (gpu.usage & GPUTextureUsage.TEXTURE_BINDING) ? gpu : undefined;
  }

  private renderSize(eyes: readonly Camera[]) {
    const eyeViewport = (eyes[0] as Camera & {viewport?: Vector4}).viewport;
    if (eyes.length === 2 && eyeViewport) return this.size.set(eyeViewport.z, eyeViewport.w);
    const target = this.renderer.getRenderTarget();
    if (target) return this.size.set(target.width, target.height);
    this.renderer.getDrawingBufferSize(this.size);
    this.renderer.getViewport(this.viewport);
    this.renderer.getSize(this.fullSize);
    if (this.viewport.z !== this.fullSize.x || this.viewport.w !== this.fullSize.y) {
      const ratio = this.renderer.getPixelRatio();
      this.size.set(Math.floor(this.viewport.z * ratio), Math.floor(this.viewport.w * ratio));
    }
    return this.size;
  }
}
