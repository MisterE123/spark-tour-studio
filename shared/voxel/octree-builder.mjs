// SPDX-License-Identifier: MIT
// Copyright (c) 2011-2026 PlayCanvas Ltd.
// Follows the octree writer of PlayCanvas splat-transform v3.13.1, commit
// 6a750f9a468ec3560a86a37d137d4132f6167938:
//   https://github.com/playcanvas/splat-transform/blob/6a750f9a468ec3560a86a37d137d4132f6167938/src/lib/writers/sparse-octree.ts
//   https://github.com/playcanvas/splat-transform/blob/6a750f9a468ec3560a86a37d137d4132f6167938/src/lib/writers/write-voxel.ts
// Local changes: rewritten for a small dense grid (plain arrays per level in
// place of sorted Morton streams). The node order, the leaf order, the
// collapse of solid regions, the tree depth and the metadata are upstream's,
// so that the same voxels give the same bytes. The MIT notice that covers
// upstream's code is in licenses/SuperSplat-Viewer-LICENSE.txt (PlayCanvas
// publishes both projects under it).

// Builds a format 1.1 voxel octree from a function that says which voxels are
// solid. It exists for tests and small fixtures: it visits every voxel of the
// grid, so it is correct and simple, not fast. Real collision comes from
// splat-transform's GPU pipeline.

import { SOLID_LEAF_MARKER } from './collision.mjs';

const LEAF_SIZE = 4;
const EMPTY = 0;
const SOLID = 1;
const MIXED = 2;

/** Largest value of a node's 24-bit offset field. */
const MAX_OFFSET = 0x00ffffff;

/**
 * @typedef {object} OctreeLevel
 * @property {number} nx Cells along X.
 * @property {number} ny Cells along Y.
 * @property {number} nz Cells along Z.
 * @property {Uint8Array} types EMPTY, SOLID or MIXED per cell, x fastest.
 */

/**
 * Build a voxel octree in SuperSplat's format 1.1.
 *
 * @param {object} options - What to build.
 * @param {[number, number, number]} options.size - Voxels along X, Y and Z. Each is rounded up to
 * a whole number of 4-voxel blocks, as the format's grid bounds are; the added voxels are empty.
 * @param {(ix: number, iy: number, iz: number) => boolean} options.solid - Whether a voxel is solid.
 * Called once for each voxel inside `size`.
 * @param {number} [options.voxelResolution] - Size of a voxel in metres. Default 0.05.
 * @param {[number, number, number]} [options.origin] - World position of the grid's minimum corner.
 * Default the world origin.
 * @returns {{metadata: import('./collision.mjs').VoxelMetadata, buffer: ArrayBuffer}} The
 * contents of the .voxel.json file and of the .voxel.bin file.
 */
export function buildVoxelOctree({ size, solid, voxelResolution = 0.05, origin = [0, 0, 0] }) {
    if (!Array.isArray(size) || size.length !== 3 || !size.every(n => Number.isInteger(n) && n > 0)) {
        throw new Error('buildVoxelOctree needs a size of three positive whole numbers.');
    }
    if (!Number.isFinite(voxelResolution) || voxelResolution <= 0) {
        throw new Error('buildVoxelOctree needs a positive voxel resolution.');
    }

    // --- Level 0: one cell per 4x4x4 block, with the block's 64-bit mask (bit z*16 + y*4 + x) ---
    const nbx = Math.ceil(size[0] / LEAF_SIZE);
    const nby = Math.ceil(size[1] / LEAF_SIZE);
    const nbz = Math.ceil(size[2] / LEAF_SIZE);
    const blockTypes = new Uint8Array(nbx * nby * nbz);
    const masks = new Uint32Array(blockTypes.length * 2);
    for (let bz = 0; bz < nbz; bz++) {
        for (let by = 0; by < nby; by++) {
            for (let bx = 0; bx < nbx; bx++) {
                let lo = 0;
                let hi = 0;
                for (let bit = 0; bit < 64; bit++) {
                    const ix = bx * LEAF_SIZE + (bit & 3);
                    const iy = by * LEAF_SIZE + ((bit >> 2) & 3);
                    const iz = bz * LEAF_SIZE + (bit >> 4);
                    if (ix >= size[0] || iy >= size[1] || iz >= size[2] || !solid(ix, iy, iz)) continue;
                    if (bit < 32) lo |= 1 << bit;
                    else hi |= 1 << (bit - 32);
                }
                const block = bx + nbx * (by + nby * bz);
                masks[block * 2] = lo;
                masks[block * 2 + 1] = hi;
                blockTypes[block] = lo === 0 && hi === 0 ? EMPTY : (lo === -1 && hi === -1 ? SOLID : MIXED);
            }
        }
    }

    // --- Levels above: a cell covers 2x2x2 cells of the level below. It is solid only when all
    // eight exist and are solid, which is what lets a solid region be stored as one node. ---
    const maxDepth = Math.max(1, Math.ceil(Math.log2(Math.max(nbx, nby, nbz))));
    /** @type {OctreeLevel[]} */
    const levels = [{ nx: nbx, ny: nby, nz: nbz, types: blockTypes }];
    // Upstream stops at the first level whose only occupied cell is the one at the origin, even
    // when the grid would need more levels to span it, and records that depth. The file then
    // describes a tree that reaches less far than the grid; everything beyond it is empty.
    let treeDepth = 0;
    for (let depth = 1; depth <= maxDepth && !treeDepth; depth++) {
        const below = levels[depth - 1];
        const nx = Math.ceil(below.nx / 2);
        const ny = Math.ceil(below.ny / 2);
        const nz = Math.ceil(below.nz / 2);
        const types = new Uint8Array(nx * ny * nz);
        let occupied = 0;
        for (let z = 0; z < nz; z++) {
            for (let y = 0; y < ny; y++) {
                for (let x = 0; x < nx; x++) {
                    let children = 0;
                    let solidChildren = 0;
                    for (let octant = 0; octant < 8; octant++) {
                        const type = cellType(below, 2 * x + (octant & 1), 2 * y + ((octant >> 1) & 1), 2 * z + (octant >> 2));
                        if (type !== EMPTY) children++;
                        if (type === SOLID) solidChildren++;
                    }
                    if (children === 0) continue;
                    types[x + nx * (y + ny * z)] = solidChildren === 8 ? SOLID : MIXED;
                    occupied++;
                }
            }
        }
        levels.push({ nx, ny, nz, types });
        if (occupied === 0 || (occupied === 1 && types[0] !== EMPTY)) treeDepth = depth;
    }
    // maxDepth levels always reduce the grid to one cell, so the loop has set the depth.

    // --- Flatten breadth first: each wave is the children of the wave before, in the order of
    // their parents and then of their octant (x lowest bit, z highest). A node's children are
    // contiguous, and a leaf's mask index is its place among the mixed leaves in this order. ---
    /** @type {number[]} */
    const nodes = [];
    /** @type {number[]} */
    const leafData = [];
    let numInteriorNodes = 0;
    let numMixedLeaves = 0;
    const root = levels[treeDepth];
    /** @type {{level: number, x: number, y: number, z: number}[]} */
    let wave = root.types[0] === EMPTY ? [] : [{ level: treeDepth, x: 0, y: 0, z: 0 }];
    while (wave.length) {
        /** @type {{position: number, cell: {level: number, x: number, y: number, z: number}}[]} */
        const interiors = [];
        for (const cell of wave) {
            const type = cellType(levels[cell.level], cell.x, cell.y, cell.z);
            if (type === SOLID) {
                nodes.push(SOLID_LEAF_MARKER);
            } else if (cell.level === 0) {
                const block = cell.x + nbx * (cell.y + nby * cell.z);
                nodes.push(leafData.length / 2);
                leafData.push(masks[block * 2], masks[block * 2 + 1]);
                numMixedLeaves++;
            } else {
                // The children's position is known once the whole wave has been written.
                interiors.push({ position: nodes.length, cell });
                nodes.push(0);
                numInteriorNodes++;
            }
        }
        /** @type {typeof wave} */
        const next = [];
        for (const { position, cell } of interiors) {
            const below = levels[cell.level - 1];
            const firstChild = nodes.length + next.length;
            let childMask = 0;
            for (let octant = 0; octant < 8; octant++) {
                const x = 2 * cell.x + (octant & 1);
                const y = 2 * cell.y + ((octant >> 1) & 1);
                const z = 2 * cell.z + (octant >> 2);
                if (cellType(below, x, y, z) === EMPTY) continue;
                childMask |= 1 << octant;
                next.push({ level: cell.level - 1, x, y, z });
            }
            nodes[position] = ((childMask << 24) | firstChild) >>> 0;
        }
        if (nodes.length + next.length > MAX_OFFSET + 1) {
            throw new Error('The voxel grid needs more nodes than the octree format can address.');
        }
        wave = next;
    }

    const buffer = new ArrayBuffer((nodes.length + leafData.length) * 4);
    const words = new Uint32Array(buffer);
    words.set(nodes, 0);
    words.set(leafData, nodes.length);

    const min = [origin[0], origin[1], origin[2]];
    const max = [
        origin[0] + nbx * LEAF_SIZE * voxelResolution,
        origin[1] + nby * LEAF_SIZE * voxelResolution,
        origin[2] + nbz * LEAF_SIZE * voxelResolution
    ];
    return {
        metadata: {
            version: '1.1',
            asset: { generator: '3DGS Perspectives Studio octree-builder' },
            gridBounds: { min, max },
            // upstream records the bounds of the Gaussians here; a grid has only its own
            sceneBounds: { min: [...min], max: [...max] },
            voxelResolution,
            leafSize: LEAF_SIZE,
            treeDepth,
            numInteriorNodes,
            numMixedLeaves,
            nodeCount: nodes.length,
            leafDataCount: leafData.length
        },
        buffer
    };
}

/**
 * @param {OctreeLevel} level - A level of the tree under construction.
 * @param {number} x - Cell X.
 * @param {number} y - Cell Y.
 * @param {number} z - Cell Z.
 * @returns {number} The cell's type; a cell past the level's extent is empty.
 */
function cellType(level, x, y, z) {
    if (x >= level.nx || y >= level.ny || z >= level.nz) return EMPTY;
    return level.types[x + level.nx * (y + level.ny * z)];
}
