import type { Texture } from 'three';
import type { WebGPURenderer } from 'three/webgpu';
import type { SogArrays } from './sh';

export const SOURCE_BLOCK_SIZE = 128;
export const SOURCE_BLOCK_MAX_STD_DEV = 4;

const FLOATS_PER_BLOCK = 6;
const WORKGROUP_SIZE = 64;
const pipelines = new WeakMap<GPUDevice, Promise<GPUComputePipeline>>();
const files = new WeakMap<SogArrays, {version: number; count: number; bounds: Promise<Float32Array | undefined>}>();

const shader = /* wgsl */ `
struct Params { count: u32, dispatchX: u32 }
struct Bounds { lo: vec3f, invalid: u32, hi: vec3f }

@group(0) @binding(0) var centers: texture_2d_array<u32>;
@group(0) @binding(1) var scales: texture_2d_array<u32>;
@group(0) @binding(2) var<uniform> params: Params;
@group(0) @binding(3) var<storage, read_write> output: array<u32>;
var<workgroup> scratch: array<Bounds, ${WORKGROUP_SIZE}>;

const limit = 1e30;
const stdDev = ${SOURCE_BLOCK_MAX_STD_DEV}.0;

fn emptyBounds() -> Bounds {
  return Bounds(vec3f(limit), 0u, vec3f(-limit));
}

fn invalidHalf(bits: u32) -> bool {
  // Negative infinity is the valid log encoding of a collapsed scale.
  return (bits & 0x7c00u) == 0x7c00u && bits != 0xfc00u;
}

fn extend(bounds: Bounds, index: u32) -> Bounds {
  if (index >= params.count) { return bounds; }
  let dims = textureDimensions(centers);
  let row = index / dims.x;
  let xy = vec2i(i32(index % dims.x), i32(row % dims.y));
  let layer = i32(row / dims.y);
  let a = textureLoad(centers, xy, layer, 0);
  let b = textureLoad(scales, xy, layer, 0);
  let center = bitcast<vec3f>(a.xyz);
  // Check the encoded bits so that NaNs cannot disappear in min/max or exp.
  if (any((a.xyz & vec3u(0x7f800000u)) == vec3u(0x7f800000u)) ||
      any(abs(center) > vec3f(limit)) ||
      invalidHalf(b.y & 0xffffu) || invalidHalf(b.y >> 16u) || invalidHalf(b.z & 0xffffu)) {
    return Bounds(bounds.lo, 1u, bounds.hi);
  }
  let logScale = vec3f(unpack2x16float(b.y), unpack2x16float(b.z).x);
  let sigma = exp(max(logScale.x, max(logScale.y, logScale.z)));
  let alpha = clamp(f32(a.w >> 24u) * (4.0 / 128.0) - 3.0, 1.0, 5.0);
  // Cover both Radix's default LOD inflation and its non-inflated tail.
  let footprint = max(stdDev * exp((alpha * alpha - 1.0) / (3.0 * 2.718281828459045)),
                      stdDev + (alpha - 1.0) * 0.7);
  let radius = sigma * footprint;
  if (!(radius >= 0.0 && radius <= limit)) {
    return Bounds(bounds.lo, 1u, bounds.hi);
  }
  // Pad before reducing to stay outward in float32 GPU arithmetic.
  let extent = vec3f(radius * 1.00001) + max(abs(center), vec3f(1e-24)) * 1e-6;
  return Bounds(min(bounds.lo, center - extent), bounds.invalid, max(bounds.hi, center + extent));
}

@compute @workgroup_size(${WORKGROUP_SIZE})
fn compute(@builtin(workgroup_id) group: vec3u, @builtin(local_invocation_index) lane: u32) {
  let block = group.x + group.y * params.dispatchX;
  let first = block * ${SOURCE_BLOCK_SIZE}u;
  if (first >= params.count) { return; }
  let local = extend(emptyBounds(), first + lane);
  scratch[lane] = extend(local, first + lane + ${WORKGROUP_SIZE}u);
  workgroupBarrier();
  for (var stride = ${WORKGROUP_SIZE / 2}u; stride > 0u; stride >>= 1u) {
    if (lane < stride) {
      let a = scratch[lane];
      let b = scratch[lane + stride];
      scratch[lane] = Bounds(min(a.lo, b.lo), a.invalid | b.invalid, max(a.hi, b.hi));
    }
    workgroupBarrier();
  }
  if (lane == 0u) {
    let bound = scratch[0];
    let base = block * ${FLOATS_PER_BLOCK}u;
    for (var axis = 0u; axis < 3u; axis++) {
      output[base + axis] = select(bitcast<u32>(bound.lo[axis]), 0x7fc00000u, bound.invalid != 0u);
      output[base + axis + 3u] = select(bitcast<u32>(bound.hi[axis]), 0x7fc00000u, bound.invalid != 0u);
    }
  }
}
`;

type NativeBackend = {
  isWebGPUBackend?: boolean;
  device?: GPUDevice;
  get(texture: Texture): {texture?: GPUTexture};
};

function pipelineFor(device: GPUDevice) {
  let pipeline = pipelines.get(device);
  if (!pipeline) {
    pipeline = device.createComputePipelineAsync({
      layout: 'auto',
      compute: {module: device.createShaderModule({code: shader}), entryPoint: 'compute'},
    });
    pipelines.set(device, pipeline);
  }
  return pipeline;
}

async function readBlocks(renderer: WebGPURenderer, file: SogArrays, count: number, version: number) {
  const backend = renderer.backend as unknown as NativeBackend;
  const device = backend.isWebGPUBackend && backend.device;
  if (!device || file.layout !== 'extSplats' || file.arrays.renderer !== renderer) return;
  if (count === 0) return new Float32Array(0);
  if (!Number.isSafeInteger(count) || count < 0 || count > 0x7fffffff) return;
  const blocks = Math.ceil(count / SOURCE_BLOCK_SIZE);
  const bytes = blocks * FLOATS_PER_BLOCK * Float32Array.BYTES_PER_ELEMENT;
  const dispatchX = Math.min(blocks, device.limits.maxComputeWorkgroupsPerDimension);
  const dispatchY = Math.ceil(blocks / dispatchX);
  if (dispatchY > device.limits.maxComputeWorkgroupsPerDimension ||
      bytes > device.limits.maxStorageBufferBindingSize || bytes > device.limits.maxBufferSize) return;
  const pipeline = await pipelineFor(device);
  if (file.arrays.version !== version || file.arrays.count !== count) return;
  const bundle = file.arrays.bundle('extSplats');
  if (bundle.def.packing !== 1) return;
  const a = backend.get(bundle.channels.extA.texture).texture;
  const b = backend.get(bundle.channels.extB.texture).texture;
  if (!a || !b || [a, b].some(texture => texture.format !== 'rgba32uint' || texture.dimension !== '2d' ||
      !(texture.usage & GPUTextureUsage.TEXTURE_BINDING) || texture.width !== a.width ||
      texture.height !== a.height || texture.depthOrArrayLayers !== a.depthOrArrayLayers) ||
      count > a.width * a.height * a.depthOrArrayLayers) return;

  let params: GPUBuffer | undefined, output: GPUBuffer | undefined, staging: GPUBuffer | undefined;
  try {
    device.pushErrorScope('validation');
    device.pushErrorScope('out-of-memory');
    try {
      params = device.createBuffer({size: 8, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST});
      output = device.createBuffer({size: bytes, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC});
      staging = device.createBuffer({size: bytes, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ});
      device.queue.writeBuffer(params, 0, new Uint32Array([count, dispatchX]));
      const bindGroup = device.createBindGroup({layout: pipeline.getBindGroupLayout(0), entries: [
        {binding: 0, resource: a.createView({dimension: '2d-array'})},
        {binding: 1, resource: b.createView({dimension: '2d-array'})},
        {binding: 2, resource: {buffer: params}},
        {binding: 3, resource: {buffer: output}},
      ]});
      const encoder = device.createCommandEncoder();
      const pass = encoder.beginComputePass();
      pass.setPipeline(pipeline);
      pass.setBindGroup(0, bindGroup);
      pass.dispatchWorkgroups(dispatchX, dispatchY);
      pass.end();
      encoder.copyBufferToBuffer(output, 0, staging, 0, bytes);
      device.queue.submit([encoder.finish()]);
    } finally {
      // Pop synchronously so renderer work cannot end up in these scopes.
      const errors = [device.popErrorScope(), device.popErrorScope()];
      if ((await Promise.all(errors)).some(Boolean)) return;
    }
    await staging.mapAsync(GPUMapMode.READ);
    if (file.arrays.version !== version || file.arrays.count !== count) return;
    return new Float32Array(staging.getMappedRange().slice(0));
  } finally {
    staging?.destroy();
    output?.destroy();
    params?.destroy();
  }
}

/** Local geometric bounds only. A culler must allow for screen-space blur.
 * Nonfinite boxes mean unknown. Keep them, along with files with no result. */
export async function readSourceBlocks(renderer: WebGPURenderer, file: SogArrays): Promise<Float32Array | undefined> {
  if (file.arrays.renderer !== renderer) return;
  const {version, count} = file.arrays;
  const cached = files.get(file);
  if (cached?.version === version && cached.count === count) return cached.bounds;
  const bounds = readBlocks(renderer, file, count, version).catch(() => undefined);
  files.set(file, {version, count, bounds});
  return bounds;
}
