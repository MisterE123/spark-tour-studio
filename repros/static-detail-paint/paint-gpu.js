const splatShader = `
struct Splat { centerAxis0:vec4f, axis1:vec4f, color:vec4f }
@group(0) @binding(0) var<storage,read> splats:array<Splat>;
@group(0) @binding(1) var<storage,read> indices:array<u32>;
struct Varying { @builtin(position) position:vec4f, @location(0) uv:vec2f, @location(1) color:vec4f }
const quad = array(vec2f(-1,-1),vec2f(1,-1),vec2f(-1,1),vec2f(-1,1),vec2f(1,-1),vec2f(1,1));
override width:f32;
override height:f32;
@vertex fn vs(@builtin(vertex_index) v:u32, @builtin(instance_index) i:u32) -> Varying {
  let s = splats[indices[i]];
  let uv = 3.*quad[v];
  let pixel = s.centerAxis0.xy + s.centerAxis0.zw*uv.x + s.axis1.xy*uv.y;
  let ndc = pixel/vec2f(width,height)*vec2f(2,-2)+vec2f(-1,1);
  return Varying(vec4f(ndc,0,1),uv,s.color);
}
@fragment fn fs(in:Varying) -> @location(0) vec4f {
  let r2 = dot(in.uv,in.uv);
  if (r2>9.) { discard; }
  let alpha = clamp(in.color.a*exp(-.5*r2),0.,.995);
  return vec4f(clamp(in.color.rgb,vec3f(0),vec3f(1))*alpha,alpha);
}`;
const presentShader = `
@group(0) @binding(0) var source:texture_2d<f32>;
@vertex fn vs(@builtin(vertex_index) i:u32) -> @builtin(position) vec4f {
  let p = array(vec2f(-1,-1),vec2f(3,-1),vec2f(-1,3));
  return vec4f(p[i],0,1);
}
@fragment fn fs(@builtin(position) p:vec4f) -> @location(0) vec4f {
  return textureLoad(source,vec2i(p.xy),0);
}`;
const format = 'rgba8unorm';

export async function openGpu(config) {
  const adapter = await navigator.gpu?.requestAdapter({ powerPreference: 'high-performance' });
  if (!adapter) throw Error('No WebGPU adapter.');
  const timestamps = adapter.features.has('timestamp-query');
  const device = await adapter.requestDevice({ requiredFeatures: timestamps ? ['timestamp-query'] : [] });
  const errors = [];
  device.addEventListener('uncapturederror', (e) => errors.push(e.error.message));
  const { width, height } = config;
  const module = device.createShaderModule({ code: splatShader });
  const blend = { operation: 'add', srcFactor: 'one', dstFactor: 'one-minus-src-alpha' };
  const splats = await device.createRenderPipelineAsync({
    layout: 'auto',
    vertex: { module, entryPoint: 'vs', constants: { width, height } },
    primitive: { topology: 'triangle-list' },
    fragment: { module, entryPoint: 'fs', targets: [{ format, blend: { color: blend, alpha: blend } }] },
  });
  const blit = device.createShaderModule({ code: presentShader });
  const present = await device.createRenderPipelineAsync({
    layout: 'auto',
    vertex: { module: blit, entryPoint: 'vs' },
    fragment: { module: blit, entryPoint: 'fs', targets: [{ format }] },
  });
  function target() {
    const texture = device.createTexture({
      size: [width, height],
      format,
      usage:
        GPUTextureUsage.RENDER_ATTACHMENT |
        GPUTextureUsage.COPY_SRC |
        GPUTextureUsage.COPY_DST |
        GPUTextureUsage.TEXTURE_BINDING,
    });
    const view = texture.createView();
    const binding = device.createBindGroup({
      layout: present.getBindGroupLayout(0),
      entries: [{ binding: 0, resource: view }],
    });
    return { texture, view, binding };
  }
  function buffer(array) {
    const storage = device.createBuffer({
      size: Math.max(4, array.byteLength),
      usage: GPUBufferUsage.STORAGE,
      mappedAtCreation: true,
    });
    new Uint8Array(storage.getMappedRange()).set(
      new Uint8Array(array.buffer, array.byteOffset, array.byteLength),
    );
    storage.unmap();
    return storage;
  }
  function upload({ data, order, coarse, bins }) {
    const sizes = [order.length, coarse.length, ...bins.map((b) => b.length)];
    const indices = new Uint32Array(sizes.reduce((a, b) => a + b, 0));
    let offset = 0;
    const ranges = [order, coarse, ...bins].map((batch) => {
      indices.set(batch, offset);
      const range = { start: offset, count: batch.length };
      offset += batch.length;
      return range;
    });
    const storage = [buffer(data), buffer(indices)];
    const binding = device.createBindGroup({
      layout: splats.getBindGroupLayout(0),
      entries: storage.map((buffer, binding) => ({ binding, resource: { buffer } })),
    });
    return { binding, storage, direct: ranges[0], coarse: ranges[1], tiles: ranges.slice(2) };
  }
  function querySession() {
    const maxQueries = 4096;
    const querySet = timestamps && device.createQuerySet({ type: 'timestamp', count: maxQueries });
    const entries = [],
      steps = [];
    function stamp(label) {
      if (!timestamps) return {};
      const beginningOfPassWriteIndex = entries.length * 2;
      if (beginningOfPassWriteIndex + 1 >= maxQueries) throw Error('Too many pass timestamps for this run.');
      entries.push({ label });
      return {
        timestampWrites: {
          querySet,
          beginningOfPassWriteIndex,
          endOfPassWriteIndex: beginningOfPassWriteIndex + 1,
        },
      };
    }
    async function step(label, encode) {
      const start = performance.now(),
        first = entries.length,
        encoder = device.createCommandEncoder();
      encode(encoder, stamp);
      const command = encoder.finish(),
        submitted = performance.now();
      device.queue.submit([command]);
      // Deliberate backpressure, not an XR frame interval. Read timestamps once after the trial.
      await device.queue.onSubmittedWorkDone();
      const end = performance.now();
      steps.push({ label, first, last: entries.length, encodeMs: submitted - start, wallMs: end - start });
    }
    async function finish() {
      const count = entries.length * 2;
      if (timestamps && count) {
        const resolve = device.createBuffer({
          size: count * 8,
          usage: GPUBufferUsage.QUERY_RESOLVE | GPUBufferUsage.COPY_SRC,
        });
        const read = device.createBuffer({
          size: count * 8,
          usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ,
        });
        const encoder = device.createCommandEncoder();
        encoder.resolveQuerySet(querySet, 0, count, resolve, 0);
        encoder.copyBufferToBuffer(resolve, 0, read, 0, count * 8);
        device.queue.submit([encoder.finish()]);
        await read.mapAsync(GPUMapMode.READ);
        const times = new BigUint64Array(read.getMappedRange());
        entries.forEach((entry, i) => {
          entry.ms = Number(times[2 * i + 1] - times[2 * i]) / 1e6;
        });
        for (const step of steps)
          step.gpuSpanMs = Number(times[step.last * 2 - 1] - times[step.first * 2]) / 1e6;
        read.unmap();
        read.destroy();
        resolve.destroy();
      }
      if (querySet) querySet.destroy();
      return steps.map(({ first, last, ...step }) => {
        const passes = entries.slice(first, last);
        return { ...step, gpuMs: timestamps ? passes.reduce((sum, p) => sum + p.ms, 0) : null, passes };
      });
    }
    return { step, finish };
  }
  function attachment(image, loadOp) {
    return { view: image.view, loadOp, storeOp: 'store', clearValue: [0, 0, 0, 0] };
  }
  function draw(encoder, stamp, label, image, scene, range, loadOp = 'clear', rect) {
    const pass = encoder.beginRenderPass({ colorAttachments: [attachment(image, loadOp)], ...stamp(label) });
    pass.setPipeline(splats);
    pass.setBindGroup(0, scene.binding);
    if (rect) pass.setScissorRect(...rect);
    if (range.count) pass.draw(6, range.count, 0, range.start);
    pass.end();
  }
  function display(encoder, stamp, cache, output) {
    const pass = encoder.beginRenderPass({
      colorAttachments: [attachment(output, 'clear')],
      ...stamp('present'),
    });
    pass.setPipeline(present);
    pass.setBindGroup(0, cache.binding);
    pass.draw(3);
    pass.end();
  }
  function replaceTile(encoder, src, dst, [x, y, w, h]) {
    encoder.copyTextureToTexture(
      { texture: src.texture, origin: [x, y] },
      { texture: dst.texture, origin: [x, y] },
      [w, h],
    );
  }
  async function pixels(image) {
    const bytesPerRow = Math.ceil((width * 4) / 256) * 256;
    const read = device.createBuffer({
      size: bytesPerRow * height,
      usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ,
    });
    const encoder = device.createCommandEncoder();
    encoder.copyTextureToBuffer({ texture: image.texture }, { buffer: read, bytesPerRow }, [width, height]);
    device.queue.submit([encoder.finish()]);
    await read.mapAsync(GPUMapMode.READ);
    const padded = new Uint8Array(read.getMappedRange()),
      result = new Uint8Array(width * height * 4);
    for (let y = 0; y < height; y++)
      result.set(padded.subarray(y * bytesPerRow, y * bytesPerRow + width * 4), y * width * 4);
    read.unmap();
    read.destroy();
    return result;
  }
  const info = adapter.info;
  return {
    target,
    upload,
    draw,
    display,
    replaceTile,
    pixels,
    querySession,
    errors,
    device,
    adapter: {
      vendor: info.vendor,
      architecture: info.architecture,
      device: info.device,
      description: info.description,
      isFallbackAdapter: info.isFallbackAdapter ?? adapter.isFallbackAdapter ?? null,
      timestamps,
    },
  };
}
