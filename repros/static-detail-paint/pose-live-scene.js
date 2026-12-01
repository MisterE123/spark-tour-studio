export const groups = 2048,
  children = 4,
  stride = 12,
  side = 768,
  focal = 0.78 * side;
export function fixture() {
  let state = 7229;
  const random = () => (state = (Math.imul(state, 1664525) + 1013904223) >>> 0) / 4294967296;
  const data = new Float32Array(groups * (children + 1) * stride);
  function put(id, x, y, z, s, roll, red, green, blue, alpha) {
    data.set([x, y, z, 0, s, s * 0.42, s * 0.65, roll, red, green, blue, alpha], id * stride);
  }
  for (let g = 0; g < groups; g++) {
    const x = (random() - 0.5) * 3.4,
      y = (random() - 0.5) * 2.9,
      z = 1.4 + random() * 1.8;
    const r = random(),
      b = random(),
      v = random(),
      roll = random() * Math.PI;
    put(g, x, y, z, 0.035, roll, r, v, b, 0.63);
    for (let j = 0; j < children; j++) {
      const id = groups + children * g + j;
      put(
        id,
        x + (random() - 0.5) * 0.055,
        y + (random() - 0.5) * 0.05,
        z + (random() - 0.5) * 0.1,
        0.012 + 0.008 * random(),
        roll + 0.4 * random(),
        0.65 * r + 0.35 * random(),
        0.65 * v + 0.35 * random(),
        0.65 * b + 0.35 * random(),
        0.5 + 0.35 * random(),
      );
    }
  }
  return data;
}
export function eyePose(pose, offset) {
  const angle = (pose.yaw * Math.PI) / 180,
    c = Math.cos(angle),
    s = Math.sin(angle);
  return { x: pose.x + offset * c, z: -offset * s, c, s };
}

// Independent CPU projection and stable sort used only *after* the submitted stereo frame is read back.
export function reference(world, admitted, eye) {
  const data = [],
    depths = [],
    ids = [];
  const active = groups + (children - 1) * admitted;
  for (let j = 0; j < active; j++) {
    const id = j < admitted * children ? groups + j : j - (children - 1) * admitted;
    const i = id * stride,
      x = world[i] - eye.x,
      y = world[i + 1],
      z = world[i + 2] - eye.z;
    const X = eye.c * x - eye.s * z,
      Z = eye.s * x + eye.c * z;
    const k = focal / Z,
      roll = world[i + 7],
      c = Math.cos(roll),
      s = Math.sin(roll);
    const axes = [
      [c, s, 0],
      [-s, c, 0],
      [0, 0, 1],
    ];
    let xx = 0.3,
      xy = 0,
      yy = 0.3;
    for (let n = 0; n < 3; n++) {
      const [wx, wy, wz] = axes[n],
        vx = eye.c * wx - eye.s * wz,
        vz = eye.s * wx + eye.c * wz;
      const scale = world[i + 4 + n],
        dx = k * scale * (vx - (X / Z) * vz),
        dy = -k * scale * (wy - (y / Z) * vz);
      xx += dx * dx;
      xy += dx * dy;
      yy += dy * dy;
    }
    const l11 = Math.sqrt(xx),
      l21 = xy / l11;
    data.push(
      side / 2 + k * X,
      side / 2 - k * y,
      l11,
      l21,
      0,
      Math.sqrt(Math.max(0, yy - l21 * l21)),
      0,
      0,
      world[i + 8],
      world[i + 9],
      world[i + 10],
      world[i + 11],
    );
    ids.push(id);
    depths.push(Z);
  }
  const order = Uint32Array.from(depths, (_, i) => i).sort(
    (a, b) => depths[b] - depths[a] || ids[a] - ids[b],
  );
  return {
    data: new Float32Array(data),
    order,
    coarse: new Uint32Array(),
    bins: [],
    orderedIds: order.map((i) => ids[i]),
  };
}

export function compare(a, b) {
  let changed = 0,
    over2 = 0,
    sum = 0,
    max = 0;
  for (let i = 0; i < a.length; i += 4) {
    let local = 0;
    for (let j = 0; j < 4; j++) {
      const d = Math.abs(a[i + j] - b[i + j]);
      sum += d;
      local = Math.max(local, d);
    }
    if (local) changed++;
    if (local > 2) over2++;
    max = Math.max(max, local);
  }
  return { changed, over2, max, mae: sum / a.length };
}
