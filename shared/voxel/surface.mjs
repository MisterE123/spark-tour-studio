// The surface of voxel collision near a point, as quads, for showing the
// collision to an author. Nothing here draws: the result is plain arrays that
// a renderer turns into one mesh. Coordinates are the voxel file's frame:
// metres, Y up.
//
// A face is shown where a solid voxel has an empty neighbour inside the grid
// and inside the cube that is scanned.
// The octree is walked once to note the state of every 4x4x4 block near the
// point; faces are then read from each block's mask and its six neighbours'
// masks, and coplanar faces of a block are joined (a whole 4x4 layer into one
// quad, otherwise runs along a row), so a flat floor costs one quad per 20 cm
// block at 5 cm voxels and not sixteen. The work is a generator that yields
// between slices, so a caller can spread it over frames.

import { SOLID_LEAF_MARKER } from './collision.mjs';

/** @typedef {import('./collision.mjs').VoxelCollision} VoxelCollision */
/** @typedef {{x: number, y: number, z: number}} Point */

/** Largest region, in blocks along one axis, that is scanned. Bounds memory to 16 MB of block states. */
const MAX_BLOCKS_ACROSS = 160;

/** Blocks handled between two yields of the generator. */
const BLOCKS_PER_SLICE = 2048;

/**
 * The six face directions: axis of the normal (0 x, 1 y, 2 z), its sign, and the two in-plane
 * axes u and v, ordered so that the quad (u0,v0) (u1,v0) (u1,v1) (u0,v1) winds counter-clockwise
 * seen from outside.
 */
const FACES = [
    { axis: 0, sign: 1, u: 1, v: 2 },
    { axis: 0, sign: -1, u: 2, v: 1 },
    { axis: 1, sign: 1, u: 2, v: 0 },
    { axis: 1, sign: -1, u: 0, v: 2 },
    { axis: 2, sign: 1, u: 0, v: 1 },
    { axis: 2, sign: -1, u: 1, v: 0 }
];

/**
 * @param {number} n - 32-bit integer.
 * @returns {number} Number of bits set.
 */
function popcount(n) {
    n >>>= 0;
    n -= (n >>> 1) & 0x55555555;
    n = (n & 0x33333333) + ((n >>> 2) & 0x33333333);
    return (((n + (n >>> 4)) & 0x0f0f0f0f) * 0x01010101) >>> 24;
}

/**
 * @typedef {object} SurfaceOptions
 * @property {number} [radius] Half the side of the cube around the centre that is shown, in
 * metres. Default 12. Reduced where the voxels are so fine that the cube would exceed 160 blocks.
 * @property {number} [maxQuads] Most quads returned. Blocks nearest the centre are taken first,
 * so a dense scene shows a smaller neighbourhood instead of stalling. Default 120000.
 */

/**
 * @typedef {object} SurfaceMesh
 * @property {Float32Array} positions Four corners per quad, x y z each.
 * @property {Float32Array} uvs Four corners per quad in voxel units, so that a texture one voxel
 * wide repeats once per voxel.
 * @property {Uint8Array} facing One value per corner: 0 for a face that looks up (something to
 * stand on), 1 for a side, 2 for a face that looks down.
 * @property {Uint32Array} indices Two triangles per quad, counter-clockwise from outside.
 * @property {number} quads Number of quads.
 * @property {boolean} capped Whether `maxQuads` cut the result short.
 * @property {number} reach Half the side of the cube actually scanned, in metres.
 */

/**
 * Build the surface mesh near a point. A generator: each `next()` does a slice of the work and
 * the final one returns the mesh. Run it to the end at once with `voxelSurface`.
 *
 * @param {VoxelCollision} collision - The scene's collision.
 * @param {Point} centre - Middle of the cube shown: the camera.
 * @param {SurfaceOptions} [options] - Size and limit.
 * @returns {Generator<undefined, SurfaceMesh, void>} The work.
 */
export function* voxelSurfaceSteps(collision, centre, options = {}) {
    const res = collision.voxelResolution;
    const block = res * 4;
    const maxQuads = Math.max(1, Math.floor(options.maxQuads ?? 120000));
    const reach = Math.min(options.radius ?? 12, (MAX_BLOCKS_ACROSS * block) / 2);
    const min = [collision.gridMinX, collision.gridMinY, collision.gridMinZ];
    const blocksOf = [Math.ceil(collision.numVoxelsX / 4), Math.ceil(collision.numVoxelsY / 4), Math.ceil(collision.numVoxelsZ / 4)];
    const at = [centre.x, centre.y, centre.z];
    // the region of blocks scanned, clipped to the grid: lo inclusive, n blocks along each axis
    const lo = [0, 0, 0];
    const n = [0, 0, 0];
    for (let a = 0; a < 3; a++) {
        const first = Math.max(0, Math.floor((at[a] - reach - min[a]) / block));
        const last = Math.min(blocksOf[a] - 1, Math.floor((at[a] + reach - min[a]) / block));
        lo[a] = first;
        n[a] = Math.max(0, last - first + 1);
    }
    const empty = () => ({ positions: new Float32Array(0), uvs: new Float32Array(0), facing: new Uint8Array(0), indices: new Uint32Array(0), quads: 0, capped: false, reach });
    const total = n[0] * n[1] * n[2];
    if (total === 0 || collision.nodes.length === 0) return empty();

    // --- State of every block in the region: 0 empty, -1 solid, else its leaf index plus one ---
    const state = new Int32Array(total);
    const nodes = collision.nodes;
    const leafData = collision.leafData;
    /** @type {{node: number, level: number, x: number, y: number, z: number}[]} */
    const stack = [{ node: 0, level: collision.treeDepth, x: 0, y: 0, z: 0 }];
    let visited = 0;
    while (stack.length) {
        const item = /** @type {NonNullable<ReturnType<typeof stack.pop>>} */ (stack.pop());
        const size = 2 ** item.level;
        // the node's cube of blocks, clipped to the region
        const x0 = Math.max(item.x, lo[0]);
        const y0 = Math.max(item.y, lo[1]);
        const z0 = Math.max(item.z, lo[2]);
        const x1 = Math.min(item.x + size, lo[0] + n[0]);
        const y1 = Math.min(item.y + size, lo[1] + n[1]);
        const z1 = Math.min(item.z + size, lo[2] + n[2]);
        if (x0 >= x1 || y0 >= y1 || z0 >= z1) continue;
        const node = nodes[item.node] >>> 0;
        const childMask = node >>> 24;
        if (node === SOLID_LEAF_MARKER || childMask === 0) {
            const value = node === SOLID_LEAF_MARKER ? -1 : (node & 0x00ffffff) + 1;
            for (let z = z0; z < z1; z++) {
                for (let y = y0; y < y1; y++) {
                    const row = (x0 - lo[0]) + n[0] * ((y - lo[1]) + n[1] * (z - lo[2]));
                    state.fill(value, row, row + (x1 - x0));
                }
            }
        } else {
            const base = node & 0x00ffffff;
            const half = size / 2;
            for (let octant = 0; octant < 8; octant++) {
                if ((childMask & (1 << octant)) === 0) continue;
                stack.push({
                    node: base + popcount(childMask & ((1 << octant) - 1)),
                    level: item.level - 1,
                    x: item.x + (octant & 1) * half,
                    y: item.y + ((octant >> 1) & 1) * half,
                    z: item.z + (octant >> 2) * half
                });
            }
        }
        if (++visited % 4096 === 0) yield;
    }

    // --- The blocks that can have a face: occupied, and not solid among six solid neighbours ---
    const stride = [1, n[0], n[0] * n[1]];
    /** @type {(index: number, a: number, coordinate: number, step: number) => number} */
    const neighbour = (index, a, coordinate, step) => {
        const c = coordinate + step;
        // Beyond the region nothing is known, and beyond the grid there is nothing to see into:
        // both count as solid, which shows no face there. The cut through a solid mass at the
        // edge of the region would otherwise be drawn as a wall.
        return c < 0 || c >= n[a] ? -1 : state[index + step * stride[a]];
    };
    const candidates = [];
    const middle = [(at[0] - min[0]) / block - 0.5, (at[1] - min[1]) / block - 0.5, (at[2] - min[2]) / block - 0.5];
    for (let z = 0; z < n[2]; z++) {
        for (let y = 0; y < n[1]; y++) {
            for (let x = 0; x < n[0]; x++) {
                const index = x + n[0] * (y + n[1] * z);
                const own = state[index];
                if (own === 0) continue;
                if (
                    own === -1 &&
                    neighbour(index, 0, x, 1) === -1 &&
                    neighbour(index, 0, x, -1) === -1 &&
                    neighbour(index, 1, y, 1) === -1 &&
                    neighbour(index, 1, y, -1) === -1 &&
                    neighbour(index, 2, z, 1) === -1 &&
                    neighbour(index, 2, z, -1) === -1
                ) {
                    continue;
                }
                const dx = x + lo[0] - middle[0];
                const dy = y + lo[1] - middle[1];
                const dz = z + lo[2] - middle[2];
                candidates.push({ index, x, y, z, distance: dx * dx + dy * dy + dz * dz });
            }
        }
        if (z % 8 === 7) yield;
    }
    // nearest first, so that a limit on quads keeps what is around the camera
    candidates.sort((a, b) => a.distance - b.distance);
    yield;

    // --- Faces ---
    let capacity = Math.min(maxQuads, Math.max(1024, candidates.length * 4));
    let positions = new Float32Array(capacity * 12);
    let uvs = new Float32Array(capacity * 8);
    let facing = new Uint8Array(capacity * 4);
    let quads = 0;
    let capped = false;
    const grow = () => {
        capacity = Math.min(maxQuads, capacity * 2);
        const p = new Float32Array(capacity * 12);
        p.set(positions);
        positions = p;
        const t = new Float32Array(capacity * 8);
        t.set(uvs);
        uvs = t;
        const f = new Uint8Array(capacity * 4);
        f.set(facing);
        facing = f;
    };
    const own = new Uint32Array(2);
    const beside = new Uint32Array(2);
    /** @type {(value: number, out: Uint32Array) => void} */
    const maskOf = (value, out) => {
        if (value === 0) {
            out[0] = 0;
            out[1] = 0;
        } else if (value === -1) {
            out[0] = 0xffffffff;
            out[1] = 0xffffffff;
        } else {
            out[0] = leafData[(value - 1) * 2];
            out[1] = leafData[(value - 1) * 2 + 1];
        }
    };
    /** @type {(mask: Uint32Array, x: number, y: number, z: number) => number} */
    const bit = (mask, x, y, z) => {
        const i = z * 16 + y * 4 + x;
        return (mask[i >> 5] >>> (i & 31)) & 1;
    };
    const corner = [0, 0, 0];
    /** @type {(face: typeof FACES[number], origin: number[], layer: number, u0: number, v0: number, u1: number, v1: number) => boolean} */
    const emit = (face, origin, layer, u0, v0, u1, v1) => {
        if (quads === capacity) {
            if (capacity === maxQuads) return false;
            grow();
        }
        const plane = layer + (face.sign > 0 ? 1 : 0);
        const kind = face.axis !== 1 ? 1 : face.sign > 0 ? 0 : 2;
        for (let k = 0; k < 4; k++) {
            const u = k === 0 || k === 3 ? u0 : u1;
            const v = k < 2 ? v0 : v1;
            corner[face.axis] = origin[face.axis] + plane;
            corner[face.u] = origin[face.u] + u;
            corner[face.v] = origin[face.v] + v;
            const p = quads * 12 + k * 3;
            positions[p] = min[0] + corner[0] * res;
            positions[p + 1] = min[1] + corner[1] * res;
            positions[p + 2] = min[2] + corner[2] * res;
            uvs[quads * 8 + k * 2] = corner[face.u];
            uvs[quads * 8 + k * 2 + 1] = corner[face.v];
            facing[quads * 4 + k] = kind;
        }
        quads++;
        return true;
    };
    const cell = [0, 0, 0];
    const origin = [0, 0, 0];
    const coordinate = [0, 0, 0];

    scan: for (let c = 0; c < candidates.length; c++) {
        const candidate = candidates[c];
        maskOf(state[candidate.index], own);
        coordinate[0] = candidate.x;
        coordinate[1] = candidate.y;
        coordinate[2] = candidate.z;
        origin[0] = (candidate.x + lo[0]) * 4;
        origin[1] = (candidate.y + lo[1]) * 4;
        origin[2] = (candidate.z + lo[2]) * 4;
        for (const face of FACES) {
            maskOf(neighbour(candidate.index, face.axis, coordinate[face.axis], face.sign), beside);
            for (let layer = 0; layer < 4; layer++) {
                // the 4x4 pattern of exposed faces in this layer, bit v * 4 + u
                let pattern = 0;
                for (let v = 0; v < 4; v++) {
                    for (let u = 0; u < 4; u++) {
                        cell[face.axis] = layer;
                        cell[face.u] = u;
                        cell[face.v] = v;
                        if (!bit(own, cell[0], cell[1], cell[2])) continue;
                        const next = layer + face.sign;
                        let covered;
                        if (next < 0 || next > 3) {
                            cell[face.axis] = next < 0 ? 3 : 0;
                            covered = bit(beside, cell[0], cell[1], cell[2]);
                        } else {
                            cell[face.axis] = next;
                            covered = bit(own, cell[0], cell[1], cell[2]);
                        }
                        if (!covered) pattern |= 1 << (v * 4 + u);
                    }
                }
                if (pattern === 0) continue;
                if (pattern === 0xffff) {
                    if (!emit(face, origin, layer, 0, 0, 4, 4)) {
                        capped = true;
                        break scan;
                    }
                    continue;
                }
                for (let v = 0; v < 4; v++) {
                    const row = (pattern >>> (v * 4)) & 15;
                    for (let u = 0; u < 4; u++) {
                        if (!(row & (1 << u))) continue;
                        let end = u + 1;
                        while (end < 4 && row & (1 << end)) end++;
                        if (!emit(face, origin, layer, u, v, end, v + 1)) {
                            capped = true;
                            break scan;
                        }
                        u = end;
                    }
                }
            }
        }
        if (c % BLOCKS_PER_SLICE === BLOCKS_PER_SLICE - 1) yield;
    }

    const indices = new Uint32Array(quads * 6);
    for (let q = 0; q < quads; q++) {
        indices[q * 6] = q * 4;
        indices[q * 6 + 1] = q * 4 + 1;
        indices[q * 6 + 2] = q * 4 + 2;
        indices[q * 6 + 3] = q * 4;
        indices[q * 6 + 4] = q * 4 + 2;
        indices[q * 6 + 5] = q * 4 + 3;
    }
    return { positions: positions.subarray(0, quads * 12), uvs: uvs.subarray(0, quads * 8), facing: facing.subarray(0, quads * 4), indices, quads, capped, reach };
}

/**
 * Build the surface mesh near a point in one go.
 *
 * @param {VoxelCollision} collision - The scene's collision.
 * @param {Point} centre - Middle of the cube shown.
 * @param {SurfaceOptions} [options] - Size and limit.
 * @returns {SurfaceMesh} The mesh.
 */
export function voxelSurface(collision, centre, options) {
    const steps = voxelSurfaceSteps(collision, centre, options);
    for (;;) {
        const step = steps.next();
        if (step.done) return step.value;
    }
}
