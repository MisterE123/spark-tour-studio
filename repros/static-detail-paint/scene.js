import { openSogInput, decodeSog } from '../../src/rendering/radix/sog/sog.ts';
import { Splats } from '../../src/rendering/radix/vendor/radix-core.module.js';

export async function loadPoints(real) {
  if (real) {
    const source = await openSogInput('/data/meta.json');
    const { data } = await decodeSog(source.source, { sh: false });
    const decode = Splats.decoder(Splats.get(data).bundle);
    const splat = Splats.makeExtSplat(),
      points = [];
    for (let i = 0; i < data.count; i++) {
      decode(i, splat);
      const { center: p, quaternion: q, scales: s, rgb: c, opacity: a } = splat;
      points.push([p.x, p.y, p.z, s.x, s.y, s.z, q.x, q.y, q.z, q.w, c.r, c.g, c.b, a]);
    }
    return points;
  }
  let state = 7283;
  function random() {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 4294967296;
  }
  const points = [];
  for (let i = 0; i < 65536; i++) {
    const x = 2 * random() - 1,
      y = 2 * random() - 1;
    const t = random() * Math.PI,
      z = 0.5 * Math.sin(4 * x) * Math.cos(3 * y) + 0.28 * random();
    points.push([
      x,
      y,
      z,
      0.004 + 0.012 * random(),
      0.002 + 0.004 * random(),
      0.004,
      0,
      0,
      Math.sin(t),
      Math.cos(t),
      0.5 + 0.45 * Math.sin(13 * x),
      0.5 + 0.45 * Math.cos(8 * y),
      0.5 + 0.45 * Math.sin(9 * z),
      0.2 + 0.55 * random(),
    ]);
  }
  return points;
}

export function framing(points) {
  const ranges = [0, 1, 2].map((axis) => {
    const values = Float64Array.from(points, (p) => p[axis]).sort();
    return [values[Math.floor(values.length * 0.05)], values[Math.floor(values.length * 0.95)]];
  });
  return {
    center: ranges.map(([a, b]) => (a + b) / 2),
    scale: 2 / Math.max(...ranges.map(([a, b]) => b - a)),
  };
}

// Screen means in pixels. Each Cholesky column spans one sigma of J R S^2 R^T J^T.
export function project(points, frame, { eye, shift }, config) {
  const { width: w, height: h, columns, rows, coarseStride } = config;
  const f = 0.72 * h,
    perRow = w / columns,
    perCol = h / rows;
  const data = [],
    depths = [],
    extents = [],
    ids = [];
  for (let id = 0; id < points.length; id++) {
    const [px, py, pz, sx, sy, sz, x, y, z, q, r, g, b, a] = points[id];
    const X = (px - frame.center[0]) * frame.scale - eye - shift;
    const Y = (py - frame.center[1]) * frame.scale,
      Z = (pz - frame.center[2]) * frame.scale + 1.85;
    if (Z < 0.08 || a < 1 / 255) continue;
    const k = f / Z,
      cx = w / 2 + k * X,
      cy = h / 2 - k * Y;
    const axes = [
      [1 - 2 * (y * y + z * z), 2 * (x * y + q * z), 2 * (x * z - q * y), sx],
      [2 * (x * y - q * z), 1 - 2 * (x * x + z * z), 2 * (y * z + q * x), sy],
      [2 * (x * z + q * y), 2 * (y * z - q * x), 1 - 2 * (x * x + y * y), sz],
    ];
    let xx = 0.3,
      xy = 0,
      yy = 0.3;
    for (const [rx, ry, rz, s] of axes) {
      const u = k * frame.scale * s * (rx - (X / Z) * rz);
      const v = -k * frame.scale * s * (ry - (Y / Z) * rz);
      xx += u * u;
      xy += u * v;
      yy += v * v;
    }
    // Bound pathological capture outliers identically in every rendering path.
    const clamp = Math.min(1, 32 / Math.sqrt(Math.max(xx, yy)));
    const l11 = Math.sqrt(xx),
      l21 = xy / l11,
      l22 = Math.sqrt(Math.max(0, yy - l21 * l21));
    const dx = 3 * Math.sqrt(xx) * clamp + 1,
      dy = 3 * Math.sqrt(yy) * clamp + 1;
    if (cx + dx < 0 || cx - dx >= w || cy + dy < 0 || cy - dy >= h) continue;
    const index = depths.length;
    data.push(cx, cy, clamp * l11, clamp * l21, 0, clamp * l22, 0, 0, r, g, b, a);
    depths.push(Z);
    ids.push(id);
    extents.push([
      Math.max(0, Math.floor((cx - dx) / perRow)),
      Math.min(columns - 1, Math.floor((cx + dx) / perRow)),
      Math.max(0, Math.floor((cy - dy) / perCol)),
      Math.min(rows - 1, Math.floor((cy + dy) / perCol)),
    ]);
  }
  const order = Uint32Array.from(depths, (_, i) => i).sort(
    (a, b) => depths[b] - depths[a] || ids[a] - ids[b],
  );
  const bins = Array.from({ length: columns * rows }, () => []);
  for (const i of order) {
    const [x0, x1, y0, y1] = extents[i];
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) bins[x + y * columns].push(i);
  }
  return {
    data: new Float32Array(data),
    order,
    coarse: order.filter((i) => ids[i] % coarseStride === 0),
    bins,
  };
}
