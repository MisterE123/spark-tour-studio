// The native Radix EWA projection already stores each eye's quantized NDC
// center, view depth, ellipse and alpha in one rgba32uint texel per splat.
// These readers match encodeNdc/encodeDepth20/encodeAngle12/encodeLogScale
// and the EWA draw in the vendored radix.module.js.
// Editor picks use the same coverage math on one screen pixel over the full
// foreground range. Keep the visibility pass's own grid, stride and ABI intact.
export const visibilityShader = projectionShader(false);
export function projectionShader(pick:boolean){return /* wgsl */ `
struct Params {
  grid: vec2u,
  count: u32,
  stride: u32,
  renderSize: vec2f,
  maxStdDev: f32,
  minAlpha: f32,
  falloff: f32,
  reliableThreshold: u32,
  footprint: u32,
  ${pick?'first: u32, cursor: vec2f,':''}
}
struct Band { opacity: atomic<u32>, reliableOpacity: atomic<u32>, depth: atomic<u32>, frontDepth: atomic<u32> }

@group(0) @binding(0) var<uniform> params: Params;
@group(0) @binding(1) var left: texture_2d_array<u32>;
@group(0) @binding(2) var right: texture_2d_array<u32>;
@group(0) @binding(3) var<storage, read_write> bands: array<Band>;
@group(0) @binding(4) var<storage, read_write> tiles: array<u32>;

const bandCount = ${pick?1024:64}u;
const depthMask = 0xfffffu;
const tauScale = 256.0;
// T = exp(-tau). Require about 72% opacity for positive surface evidence.
const frontThreshold = 326u;

fn opticalDepth(d2: f32, alpha: f32, exponent: f32) -> u32 {
  let g = exp(-0.5 * d2);
  var coverage = mix(alpha, alpha * g, params.falloff);
  if (alpha > 1.0) {
    coverage = mix(1.0, 1.0 - pow(max(0.0, 1.0 - g), exponent), params.falloff);
  }
  if (coverage < params.minAlpha) { return 0u; }
  // Round down and cap alpha so the integer sum cannot overflow.
  return u32(-log(1.0 - clamp(coverage, 0.0, 0.99)) * tauScale);
}

fn loadSplat(index: u32, eye: u32) -> vec4u {
  let dims = textureDimensions(left);
  let row = index / dims.x;
  let xy = vec2i(i32(index % dims.x), i32(row % dims.y));
  let layer = i32(row / dims.y);
  if (eye == 0u) { return textureLoad(left, xy, layer, 0); }
  return textureLoad(right, xy, layer, 0);
}

@compute @workgroup_size(64)
fn accumulate(@builtin(global_invocation_id) gid: vec3u) {
  // A varied offset in each strided block avoids always taking the same
  // spatial subdivision in Morton-ordered files. Omitted splats add no alpha.
  let hash = ((gid.x ^ (gid.x >> 16u)) * 0x45d9f3bu) >> 16u;
  let index = ${pick?'params.first + gid.x + gid.y * 65536u':'gid.x * params.stride + hash % params.stride'};
  if (index >= params.count) { return; }

  let eye = gid.z;
  let word = loadSplat(index, eye);
  let alphaCode = word.w & 255u;
  let depth = word.y & depthMask;
  if (alphaCode == 0u || depth == depthMask) { return; }

  let codes = vec2u((word.w >> 8u) & 4095u, word.w >> 20u);
  if (any(codes == vec2u(0u))) { return; }
  // Radix stores log2 radii. Match the actual footprint for a point query,
  // leaving the pager's existing broad coverage heuristic unchanged.
  let scales = ${pick?'exp2':'exp'}(vec2f(codes - 1u) * (16.0 / 4094.0) - 4.0);
  let uvCenter = (vec2f(vec2u(word.x & 65535u, word.x >> 16u)) * (2.0 / 65535.0) - 0.5);
  let center = ${pick?'(uvCenter - params.cursor) * params.renderSize + 0.5':'uvCenter * vec2f(params.grid)'};
  let opacity = f32(alphaCode) / 128.0;
  let over = opacity > 1.0;
  let alpha = select(opacity, min(opacity * 4.0 - 3.0, 5.0), over);
  let exponent = select(1.0, exp((alpha * alpha - 1.0) / 2.718281828459045), over);
  let bound = params.maxStdDev + select(0.0, (alpha - 1.0) * 0.7, over);
  let pixelPerCell = ${pick?'vec2f(1.0)':'params.renderSize / vec2f(params.grid)'};
  // Scales in the projected texture are bound radii, not one sigma.
  // Bound the set of lattice samples cheaply before decoding the angle.
  let radius = max(scales.x, scales.y) / pixelPerCell;
  var lo = vec2i(max(ceil(center - radius - 0.5), vec2f(0.0)));
  var hi = vec2i(min(floor(center + radius - 0.5), vec2f(params.grid) - 1.0));
  if (any(hi < lo)) { return; }

  let angle = f32(word.y >> 20u) * (3.141592653589793 / 4096.0);
  let s = sin(angle);
  let c = cos(angle);
  let extent = vec2f(length(scales * vec2f(c, s)), length(scales * vec2f(s, c))) / pixelPerCell;
  lo = max(lo, vec2i(ceil(center - extent - 0.5)));
  hi = min(hi, vec2i(floor(center + extent - 0.5)));
  let span = hi - lo + 1;
  if (any(span <= vec2i(0))) { return; }
  // Keep nearby evidence from giant splats while bounding the work for each
  // contribution. Cropping only lowers the amount of evidence accumulated.
  let maxFootprint = i32(params.footprint);
  if (span.x * span.y > maxFootprint) {
    let width = clamp(i32(sqrt(f32(maxFootprint * span.x) / f32(span.y))), 1, min(span.x, maxFootprint));
    let limited = vec2i(width, min(span.y, maxFootprint / width));
    lo = clamp(vec2i(floor(center)) - limited / 2, lo, hi - limited + 1);
    hi = lo + limited - 1;
  }

  let a = vec2f(c, s) * (bound / scales.x);
  let b = vec2f(s, -c) * (bound / scales.y);
  let corner = vec2f(dot(abs(a), pixelPerCell), dot(abs(b), pixelPerCell)) * 0.5;
  let bin = depth >> ${pick?10:14}u;
  let offset = eye * params.grid.x * params.grid.y;
  for (var y = lo.y; y <= hi.y; y++) {
    for (var x = lo.x; x <= hi.x; x++) {
      let pixel = (vec2f(f32(x), f32(y)) + 0.5 - center) * pixelPerCell;
      let uv = vec2f(dot(a, pixel), dot(b, pixel));
      let d2 = dot(uv, uv);
      if (d2 > bound * bound) { continue; }
      // Optical depths add independently of order. Floor contributions
      // for a lower bound on the alpha threshold used by each cell.
      let tau = opticalDepth(d2, alpha, exponent);
      if (tau == 0u) { continue; }
      let i = (offset + u32(y) * params.grid.x + u32(x)) * bandCount + bin;
      atomicAdd(&bands[i].opacity, tau);
      // Prefer the closest substantial sample within the first opaque
      // band. A farther sample in the same band still guards the rear test.
      let substantial = select(0u, depthMask + 1u, tau >= 32u);
      atomicMax(&bands[i].frontDepth, substantial | (depthMask - depth));
      // Bound the density at the least covered point of the whole cell.
      // A narrow splat passing through the center can only affect positive
      // evidence, even if it has full opacity there.
      let far = abs(uv) + corner;
      let cornerD2 = dot(far, far);
      if (cornerD2 <= bound * bound) {
        let reliable = opticalDepth(cornerD2, alpha, exponent);
        if (reliable > 0u) {
          let previous = atomicAdd(&bands[i].reliableOpacity, reliable);
          if (previous < params.reliableThreshold) { atomicMax(&bands[i].depth, depth); }
        }
      }
    }
  }
}

fn packedDepth(depth: u32) -> u32 {
  // Reserve zero for unknown. Round the depth up before packing so a
  // potential donor's nearest depth is tested against the far side.
  return min(65535u, ((depth + 15u) >> 4u) + 1u);
}

@compute @workgroup_size(64)
fn resolve(@builtin(global_invocation_id) gid: vec3u) {
  let cellCount = params.grid.x * params.grid.y;
  if (gid.x >= cellCount) { return; }
  let cell = gid.z * cellCount + gid.x;
  var sum = 0u;
  var reliableSum = 0u;
  var front = 0u;
  var reliable = 0u;
  for (var bin = 0u; bin < bandCount; bin++) {
    let i = cell * bandCount + bin;
    sum += atomicLoad(&bands[i].opacity);
    reliableSum += atomicLoad(&bands[i].reliableOpacity);
    if (front == 0u && sum >= frontThreshold) {
      let invertedDepth = atomicLoad(&bands[i].frontDepth) & depthMask;
      front = packedDepth(depthMask - invertedDepth);
    }
    if (reliable == 0u && reliableSum >= params.reliableThreshold) {
      reliable = packedDepth(atomicLoad(&bands[i].depth));
    }
    if (front != 0u && reliable != 0u) { break; }
  }
  tiles[cell] = front | (reliable << 16u);
}
`;}
