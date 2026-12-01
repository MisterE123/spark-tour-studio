import { groups, children, stride, side, focal, eyePose } from './pose-live-scene.js';

const base = `
struct Splat { position:vec4f, scaleRoll:vec4f, color:vec4f }
struct Eye { pose:vec4f, count:vec4u }
@group(0) @binding(0) var<storage,read> world:array<Splat>;
@group(0) @binding(1) var<uniform> eye:Eye;
fn toView(p:vec3f)->vec3f {
  let c=eye.pose.z; let s=eye.pose.w;
  return vec3f(c*p.x-s*p.z,p.y,s*p.x+c*p.z);
}
fn positionInView(id:u32)->vec3f {
  let p=world[id].position.xyz-vec3f(eye.pose.x,0,eye.pose.y);
  return toView(p);
}`;
const sorting =
  base +
  `
@group(0) @binding(2) var<storage,read_write> sorted:array<vec2u>;
@group(1) @binding(0) var<uniform> stage:vec4u;
@compute @workgroup_size(128) fn initialize(@builtin(global_invocation_id) gid:vec3u) {
  let i=gid.x;
  if(i>=eye.count.z){return;}
  if(i>=eye.count.y){sorted[i]=vec2u(0xffffffffu);return;}
  let admitted=eye.count.x; let end=admitted*4u;
  var id:u32;
  if(i<end) {id=eye.count.w+i;} else {id=i-end+admitted;}
  let depth=positionInView(id).z;
  sorted[i]=vec2u(0xffffffffu-bitcast<u32>(depth),id);
}
@compute @workgroup_size(128) fn comparePairs(@builtin(global_invocation_id) gid:vec3u) {
  let gap=stage.y; let a=(gid.x/gap)*gap*2u+gid.x%gap; let b=a+gap;
  if(b>=eye.count.z){return;}
  let ka=sorted[a]; let kb=sorted[b];
  let gt=ka.x>kb.x || (ka.x==kb.x && ka.y>kb.y);
  if(gt==((a&stage.x)==0u)) {sorted[a]=kb;sorted[b]=ka;}
}`;
const shader =
  base +
  `
@group(0) @binding(2) var<storage,read> sorted:array<vec2u>;
struct V { @builtin(position) pos:vec4f, @location(0) uv:vec2f, @location(1) color:vec4f }
const quad=array(vec2f(-1,-1),vec2f(1,-1),vec2f(-1,1),vec2f(-1,1),vec2f(1,-1),vec2f(1,1));
override size:f32; override focal:f32;
@vertex fn vs(@builtin(vertex_index) v:u32,@builtin(instance_index) i:u32)->V {
  let id=sorted[i].y; let p=positionInView(id);let s=world[id];
  let k=focal/p.z;let r=s.scaleRoll.w;let c=cos(r);let a=sin(r);
  let axes=array(vec3f(c,a,0)*s.scaleRoll.x, vec3f(-a,c,0)*s.scaleRoll.y,vec3f(0,0,s.scaleRoll.z));
  var xx=.3;var xy=0.;var yy=.3;
  for(var n=0u;n<3u;n++){
    let axis=toView(axes[n]);let dx=k*(axis.x-p.x/p.z*axis.z); let dy=-k*(axis.y-p.y/p.z*axis.z);
    xx+=dx*dx;xy+=dx*dy;yy+=dy*dy;
  }
  let l11=sqrt(xx);let l21=xy/l11;let l22=sqrt(max(0.,yy-l21*l21));
  let uv=quad[v]*3.;let px=vec2f(size*.5)+k*vec2f(p.x,-p.y)+vec2f(l11,l21)*uv.x+vec2f(0,l22)*uv.y;
  return V(vec4f(px/size*vec2f(2,-2)+vec2f(-1,1),0,1),uv,s.color);
}
@fragment fn fs(v:V)->@location(0) vec4f {
  let r2=dot(v.uv,v.uv);if(r2>9.){discard;}
  let alpha=clamp(v.color.a*exp(-.5*r2),0.,.995);
  return vec4f(clamp(v.color.rgb,vec3f(0),vec3f(1))*alpha,alpha);
}`;

export async function setup(gpu, world) {
  const d = gpu.device,
    capacity = groups * children;
  const worldBuffer = d.createBuffer({
    size: world.byteLength,
    usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
  });
  d.queue.writeBuffer(worldBuffer, 0, world.subarray(0, groups * stride)); // Only coarse parents are resident initially.
  let admitted = 0;
  function admit(count) {
    if (count < 0 || count > 128 || count > groups - admitted) throw Error('Invalid admission batch.');
    const begin = (groups + admitted * children) * stride,
      end = begin + count * children * stride;
    d.queue.writeBuffer(worldBuffer, 4 * begin, world.subarray(begin, end));
    admitted += count;
  }
  const stages = [];
  const alignment = d.limits.minUniformBufferOffsetAlignment;
  for (let size = 2; size <= capacity; size *= 2)
    for (let gap = size / 2; gap; gap >>= 1) stages.push([size, gap]);
  const stageBuffer = d.createBuffer({
    size: alignment * stages.length,
    usage: GPUBufferUsage.UNIFORM,
    mappedAtCreation: true,
  });
  const stageValues = new Uint32Array(stageBuffer.getMappedRange());
  stages.forEach((pair, i) => stageValues.set(pair, (i * alignment) / 4));
  stageBuffer.unmap();
  const visibility = GPUShaderStage.COMPUTE;
  const computeLayout = d.createBindGroupLayout({
    entries: [
      { binding: 0, visibility, buffer: { type: 'read-only-storage' } },
      { binding: 1, visibility, buffer: { type: 'uniform' } },
      { binding: 2, visibility, buffer: { type: 'storage' } },
    ],
  });
  const stageLayout = d.createBindGroupLayout({
    entries: [
      { binding: 0, visibility, buffer: { type: 'uniform', hasDynamicOffset: true, minBindingSize: 16 } },
    ],
  });
  const stageGroup = d.createBindGroup({
    layout: stageLayout,
    entries: [{ binding: 0, resource: { buffer: stageBuffer, size: 16 } }],
  });
  const layout = d.createPipelineLayout({ bindGroupLayouts: [computeLayout, stageLayout] });
  const module = d.createShaderModule({ code: sorting });
  const [init, sort] = await Promise.all(
    ['initialize', 'comparePairs'].map((entryPoint) =>
      d.createComputePipelineAsync({ layout, compute: { module, entryPoint } }),
    ),
  );
  const renderModule = d.createShaderModule({ code: shader }),
    blend = { operation: 'add', srcFactor: 'one', dstFactor: 'one-minus-src-alpha' };
  const render = await d.createRenderPipelineAsync({
    layout: 'auto',
    vertex: { module: renderModule, entryPoint: 'vs', constants: { size: side, focal } },
    fragment: {
      module: renderModule,
      entryPoint: 'fs',
      targets: [{ format: 'rgba8unorm', blend: { color: blend, alpha: blend } }],
    },
  });
  const eyes = [-0.032, 0.032].map((offset) => {
    const keys = d.createBuffer({
      size: capacity * 8,
      usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC,
    });
    const camera = d.createBuffer({ size: 32, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
    const entries = [worldBuffer, camera, keys].map((buffer, binding) => ({ binding, resource: { buffer } }));
    return {
      offset,
      keys,
      camera,
      rendering: d.createBindGroup({ layout: render.getBindGroupLayout(0), entries }),
      sorting: d.createBindGroup({ layout: computeLayout, entries }),
      target: gpu.target(),
    };
  });
  function encode(encoder, stamp, pose) {
    const count = groups + (children - 1) * admitted,
      padded = 2 ** Math.ceil(Math.log2(count));
    for (const eye of eyes) {
      const view = eyePose(pose, eye.offset),
        bytes = new ArrayBuffer(32);
      new Float32Array(bytes).set([view.x, view.z, view.c, view.s]);
      new Uint32Array(bytes, 16).set([admitted, count, padded, groups]);
      d.queue.writeBuffer(eye.camera, 0, bytes);
      const pass = encoder.beginComputePass(stamp('gpu-depth-sort'));
      pass.setBindGroup(0, eye.sorting);
      pass.setPipeline(init);
      pass.setBindGroup(1, stageGroup, [0]);
      pass.dispatchWorkgroups(Math.ceil(padded / 128));
      pass.setPipeline(sort);
      for (let i = 0; i < stages.length && stages[i][0] <= padded; i++) {
        pass.setBindGroup(1, stageGroup, [alignment * i]);
        pass.dispatchWorkgroups(Math.ceil(padded / 256));
      }
      pass.end();
      const paint = encoder.beginRenderPass({
        colorAttachments: [
          { view: eye.target.view, clearValue: [0, 0, 0, 0], loadOp: 'clear', storeOp: 'store' },
        ],
        ...stamp('live-splats'),
      });
      paint.setPipeline(render);
      paint.setBindGroup(0, eye.rendering);
      paint.draw(6, count);
      paint.end();
    }
  }
  async function indices(eye) {
    const count = groups + (children - 1) * admitted;
    const read = d.createBuffer({
      size: count * 8,
      usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ,
    });
    const enc = d.createCommandEncoder();
    enc.copyBufferToBuffer(eye.keys, 0, read, 0, count * 8);
    d.queue.submit([enc.finish()]);
    await read.mapAsync(GPUMapMode.READ);
    const pairs = new Uint32Array(read.getMappedRange());
    const ids = Uint32Array.from({ length: count }, (_, i) => pairs[i * 2 + 1]);
    read.unmap();
    read.destroy();
    return ids;
  }
  return {
    admit,
    encode,
    indices,
    eyes,
    get admitted() {
      return admitted;
    },
  };
}
