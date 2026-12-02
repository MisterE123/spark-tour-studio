// Tiny synthetic splat scene for a reader cross-check: a 4 x 4 m floor at y=0,
// a wall at z=1 (x in [-2,2], y in [0,1.6]) with a doorway |x|<0.4 below y=1.2,
// and an asymmetric post at (1.2, 0..1, -1.2) so that axis flips would show.
import fs from 'node:fs';
let seed = 12345; const rnd = () => (seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296;
const pts = [];
for (let i = 0; i < 6000; i++) pts.push([rnd() * 4 - 2, 0, rnd() * 4 - 2, 0.05]);
for (let i = 0; i < 3000; i++) { const x = rnd() * 4 - 2, y = rnd() * 1.6; if (Math.abs(x) < 0.4 && y < 1.2) continue; pts.push([x, y, 1, 0.05]); }
for (let i = 0; i < 600; i++) pts.push([1.2 + (rnd() - 0.5) * 0.1, rnd(), -1.2 + (rnd() - 0.5) * 0.1, 0.05]);
const props = ['x','y','z','nx','ny','nz','f_dc_0','f_dc_1','f_dc_2','opacity','scale_0','scale_1','scale_2','rot_0','rot_1','rot_2','rot_3'];
const data = new Float32Array(pts.length * props.length);
pts.forEach(([x, y, z, s], i) => { const o = i * props.length;
  // PLY frame is rotated 180 degrees about Z relative to the engine frame of the voxel output.
  data[o] = -x; data[o + 1] = -y; data[o + 2] = z; data[o + 6] = data[o + 7] = data[o + 8] = 0.5; data[o + 9] = 4;
  data[o + 10] = data[o + 11] = data[o + 12] = Math.log(s); data[o + 13] = 1; });
const header = `ply\nformat binary_little_endian 1.0\nelement vertex ${pts.length}\n` + props.map(p => `property float ${p}\n`).join('') + 'end_header\n';
fs.writeFileSync(process.argv[2], Buffer.concat([Buffer.from(header), Buffer.from(data.buffer)]));
console.log(pts.length);
