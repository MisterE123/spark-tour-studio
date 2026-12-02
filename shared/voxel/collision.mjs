// SPDX-License-Identifier: MIT
// Copyright (c) 2011-2026 PlayCanvas Ltd.
// Ported from SuperSplat Viewer v1.44.0, commit 1f3e986b3278fb66b089d174df0319e42405ed14:
//   https://github.com/playcanvas/supersplat-viewer/blob/1f3e986b3278fb66b089d174df0319e42405ed14/src/collision/collision.ts
//   https://github.com/playcanvas/supersplat-viewer/blob/1f3e986b3278fb66b089d174df0319e42405ed14/src/collision/voxel-collision.ts
// Local changes: TypeScript types became JSDoc; FlippedVoxelCollision, flipXY,
// the fetch loader and the mesh-collision constant are left out (our data is
// already in the scene's frame and the Studio loads files itself);
// parseVoxelCollision and its validation are new; isVoxelSolid and readBlock
// refuse blocks beyond the tree's reach (see _beyondTree); a sphere or capsule
// is stopped by the grid's faces as well as by solid voxels (see blocksShape),
// and a ray inside solid does not leave through a face. The queries are
// otherwise upstream's, statement for statement.
/*!
 * SuperSplat Viewer, https://github.com/playcanvas/supersplat-viewer
 *
 * MIT License
 *
 * Copyright (c) 2011-2026 PlayCanvas Ltd.
 *
 * Permission is hereby granted, free of charge, to any person obtaining a copy
 * of this software and associated documentation files (the "Software"), to deal
 * in the Software without restriction, including without limitation the rights
 * to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
 * copies of the Software, and to permit persons to whom the Software is
 * furnished to do so, subject to the following conditions:
 *
 * The above copyright notice and this permission notice shall be included in all
 * copies or substantial portions of the Software.
 *
 * THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
 * IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
 * FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
 * AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
 * LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
 * OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
 * SOFTWARE.
 */

// Collision queries on a sparse voxel octree in SuperSplat's format 1.1
// (`scene.voxel.json` + `scene.voxel.bin`, written by PlayCanvas
// splat-transform). Coordinates are the voxel file's frame: metres, Y up.
//
// The grid is the authored collision area, and nothing is known about what
// lies beyond it. A visitor must not leave it, so to a sphere or a capsule the
// space outside the grid is solid: the grid's six faces are walls, floor and
// ceiling. A ray reports only real surfaces and finds nothing beyond the grid.
// (Upstream treats outside as empty everywhere.)

/**
 * Push-out vector returned by querySphere / queryCapsule.
 *
 * @typedef {{x: number, y: number, z: number}} PushOut
 */

/**
 * Hit result returned by queryRay. `exit` is set where the hit is the ray
 * leaving solid geometry it started inside (see `exitSolid`).
 *
 * @typedef {{x: number, y: number, z: number, exit?: boolean}} RayHit
 */

/**
 * Metadata for a voxel octree file (the .voxel.json written by splat-transform).
 *
 * @typedef {object} VoxelMetadata
 * @property {string} version File format version, '1.1'.
 * @property {{generator: string}} [asset] The tool that wrote the file (informative).
 * @property {{min: number[], max: number[]}} gridBounds Grid bounds, aligned to 4x4x4 blocks.
 * @property {{min: number[], max: number[]}} [sceneBounds] Bounds of the source Gaussians (unused here).
 * @property {number} voxelResolution Size of one voxel in metres.
 * @property {number} leafSize Voxels per leaf block side (always 4).
 * @property {number} treeDepth Octree levels above the leaf blocks.
 * @property {number} [numInteriorNodes] Number of interior nodes (informative).
 * @property {number} [numMixedLeaves] Number of mixed leaves (informative).
 * @property {number} nodeCount Uint32 entries in the node array.
 * @property {number} leafDataCount Uint32 entries in the leaf array (two per mixed leaf).
 */

/** Minimum penetration depth to report (avoids floating-point noise) */
const PENETRATION_EPSILON = 1e-4;

/** Maximum iterations for iterative sphere/capsule resolution */
const MAX_RESOLVE_ITERATIONS = 4;

/**
 * Iteratively resolve penetrations by repeatedly querying the deepest overlap,
 * projecting against previous constraint normals, and accumulating the push-out.
 *
 * @param {number} cx - Initial query center X.
 * @param {number} cy - Initial query center Y.
 * @param {number} cz - Initial query center Z.
 * @param {(cx: number, cy: number, cz: number, out: PushOut) => boolean} findPenetration - Callback
 * that finds the deepest penetration from (cx, cy, cz) and writes the push vector into `scratch`.
 * Returns true if a penetration was found.
 * @param {PushOut[]} constraintNormals - Pre-allocated array of at least 3 normal vectors (mutated).
 * @param {PushOut} scratch - Pre-allocated PushOut for the callback to write into (mutated).
 * @param {PushOut} out - Receives the total accumulated push-out vector on success.
 * @returns {boolean} True if a meaningful push-out was computed.
 */
function resolveIterative(cx, cy, cz, findPenetration, constraintNormals, scratch, out) {
    let resolvedX = cx;
    let resolvedY = cy;
    let resolvedZ = cz;
    let totalPushX = 0;
    let totalPushY = 0;
    let totalPushZ = 0;
    let hadCollision = false;
    let numNormals = 0;

    for (let iter = 0; iter < MAX_RESOLVE_ITERATIONS; iter++) {
        if (!findPenetration(resolvedX, resolvedY, resolvedZ, scratch)) break;
        hadCollision = true;

        let px = scratch.x;
        let py = scratch.y;
        let pz = scratch.z;

        for (let i = 0; i < numNormals; i++) {
            const n = constraintNormals[i];
            const dot = px * n.x + py * n.y + pz * n.z;
            if (dot < 0) {
                px -= dot * n.x;
                py -= dot * n.y;
                pz -= dot * n.z;
            }
        }

        const len = Math.sqrt(scratch.x * scratch.x + scratch.y * scratch.y + scratch.z * scratch.z);
        if (len > PENETRATION_EPSILON && numNormals < 3) {
            const invLen = 1.0 / len;
            const n = constraintNormals[numNormals];
            n.x = scratch.x * invLen;
            n.y = scratch.y * invLen;
            n.z = scratch.z * invLen;
            numNormals++;
        }

        resolvedX += px;
        resolvedY += py;
        resolvedZ += pz;
        totalPushX += px;
        totalPushY += py;
        totalPushZ += pz;
    }

    const totalPushSq = totalPushX * totalPushX + totalPushY * totalPushY + totalPushZ * totalPushZ;
    const hasSignificantPush = hadCollision && totalPushSq > PENETRATION_EPSILON * PENETRATION_EPSILON;

    if (hasSignificantPush) {
        out.x = totalPushX;
        out.y = totalPushY;
        out.z = totalPushZ;
    }

    return hasSignificantPush;
}

/**
 * Solid leaf node marker: childMask = 0xFF, baseOffset = 0.
 * Unambiguous because BFS layout guarantees children always come after their parent,
 * so baseOffset = 0 is never valid for an interior node.
 */
const SOLID_LEAF_MARKER = 0xff000000 >>> 0;

/** Half-extent of the flatness sampling patch (5x5 when R=2). */
const FLAT_R = 2;

/** 1/sqrt(2), used to normalise 45-degree diagonal normals. */
const INV_SQRT2 = 1 / Math.sqrt(2);

/**
 * Surface normal candidate directions for querySurfaceNormal.
 * Each entry: [dx, dy, dz, t1x, t1y, t1z, t2x, t2y, t2z]
 *   (dx,dy,dz) = canonical normal direction (components 0 or +/-1)
 *   (t1,t2) = orthogonal tangent vectors spanning the perpendicular sampling plane
 */
const SURFACE_CANDIDATES = [
    // Axis-aligned
    [1, 0, 0, 0, 1, 0, 0, 0, 1],
    [0, 1, 0, 1, 0, 0, 0, 0, 1],
    [0, 0, 1, 1, 0, 0, 0, 1, 0],
    // XZ diagonals (vertical walls at 45 degrees)
    [1, 0, 1, 0, 1, 0, -1, 0, 1],
    [1, 0, -1, 0, 1, 0, 1, 0, 1],
    // XY diagonals (walls tilted from vertical)
    [1, 1, 0, 0, 0, 1, -1, 1, 0],
    [1, -1, 0, 0, 0, 1, 1, 1, 0],
    // YZ diagonals (sloped floors/ceilings)
    [0, 1, 1, 1, 0, 0, 0, -1, 1],
    [0, 1, -1, 1, 0, 0, 0, 1, 1]
];

/**
 * Score a surface candidate direction by sampling a 5x5 patch at three depth layers
 * shifted along the step direction. Returns the best (maximum) layer score. A "surface
 * hit" at each sample is a solid voxel whose neighbour in the step direction is empty.
 *
 * @param {VoxelCollision} collision - The voxel collision instance.
 * @param {number} ix - Voxel X index of the surface point.
 * @param {number} iy - Voxel Y index of the surface point.
 * @param {number} iz - Voxel Z index of the surface point.
 * @param {number} sx - Step X component (camera-facing direction).
 * @param {number} sy - Step Y component.
 * @param {number} sz - Step Z component.
 * @param {number} t1x - First tangent vector X.
 * @param {number} t1y - First tangent vector Y.
 * @param {number} t1z - First tangent vector Z.
 * @param {number} t2x - Second tangent vector X.
 * @param {number} t2y - Second tangent vector Y.
 * @param {number} t2z - Second tangent vector Z.
 * @returns {number} The best score across the three depth layers.
 */
function scoreSurfaceCandidate(collision, ix, iy, iz, sx, sy, sz, t1x, t1y, t1z, t2x, t2y, t2z) {
    let best = 0;
    for (let depth = 1; depth >= -1; depth--) {
        let s = 0;
        for (let da = -FLAT_R; da <= FLAT_R; da++) {
            for (let db = -FLAT_R; db <= FLAT_R; db++) {
                const px = ix + da * t1x + db * t2x - sx * depth;
                const py = iy + da * t1y + db * t2y - sy * depth;
                const pz = iz + da * t1z + db * t2z - sz * depth;
                if (collision.isVoxelSolid(px, py, pz) && !collision.isVoxelSolid(px + sx, py + sy, pz + sz)) {
                    s++;
                }
            }
        }
        if (s > best) best = s;
    }
    return best;
}

/**
 * Count the number of set bits in a 32-bit integer.
 *
 * @param {number} n - 32-bit integer.
 * @returns {number} Number of bits set to 1.
 */
function popcount(n) {
    n >>>= 0;
    n -= (n >>> 1) & 0x55555555;
    n = (n & 0x33333333) + ((n >>> 2) & 0x33333333);
    return (((n + (n >>> 4)) & 0x0f0f0f0f) * 0x01010101) >>> 24;
}

/**
 * Runtime sparse voxel octree collider.
 *
 * Holds the two-file format (.voxel.json + .voxel.bin) produced by
 * splat-transform's writeVoxel and provides ray, sphere and capsule queries.
 * Build one with `parseVoxelCollision`, which validates the file first.
 */
class VoxelCollision {
    /**
     * @param {VoxelMetadata} metadata - Contents of the .voxel.json file.
     * @param {Uint32Array} nodes - Flat Laine-Karras node array.
     * @param {Uint32Array} leafData - Leaf voxel masks: pairs of (lo, hi) Uint32 per mixed leaf.
     */
    constructor(metadata, nodes, leafData) {
        /** Grid-aligned bounds (min xyz) */
        this._gridMinX = metadata.gridBounds.min[0];
        this._gridMinY = metadata.gridBounds.min[1];
        this._gridMinZ = metadata.gridBounds.min[2];
        const res = metadata.voxelResolution;
        /** Number of voxels along each axis */
        this._numVoxelsX = Math.round((metadata.gridBounds.max[0] - metadata.gridBounds.min[0]) / res);
        this._numVoxelsY = Math.round((metadata.gridBounds.max[1] - metadata.gridBounds.min[1]) / res);
        this._numVoxelsZ = Math.round((metadata.gridBounds.max[2] - metadata.gridBounds.min[2]) / res);
        /** Size of each voxel in world units */
        this._voxelResolution = res;
        /** Voxels per leaf dimension (always 4) */
        this._leafSize = metadata.leafSize;
        /** Maximum tree depth (number of octree levels above the leaf level) */
        this._treeDepth = metadata.treeDepth;
        /** Flat Laine-Karras node array */
        this._nodes = nodes;
        /** Leaf voxel masks: pairs of (lo, hi) Uint32 per mixed leaf */
        this._leafData = leafData;

        /** Pre-allocated scratch push-out vector to avoid per-frame allocations */
        this._push = { x: 0, y: 0, z: 0 };
        /** Pre-allocated result for querySurfaceNormal to avoid per-call allocation */
        this._normalResult = { nx: 0, ny: 0, nz: 0 };
        /** Pre-allocated constraint normals for iterative corner resolution (max 3 walls) */
        this._constraintNormals = [
            { x: 0, y: 0, z: 0 },
            { x: 0, y: 0, z: 0 },
            { x: 0, y: 0, z: 0 }
        ];
    }

    /** @returns {number} Grid-aligned bounds minimum X in world units. */
    get gridMinX() {
        return this._gridMinX;
    }

    /** @returns {number} Grid-aligned bounds minimum Y in world units. */
    get gridMinY() {
        return this._gridMinY;
    }

    /** @returns {number} Grid-aligned bounds minimum Z in world units. */
    get gridMinZ() {
        return this._gridMinZ;
    }

    /** @returns {number} Number of voxels along the X axis. */
    get numVoxelsX() {
        return this._numVoxelsX;
    }

    /** @returns {number} Number of voxels along the Y axis. */
    get numVoxelsY() {
        return this._numVoxelsY;
    }

    /** @returns {number} Number of voxels along the Z axis. */
    get numVoxelsZ() {
        return this._numVoxelsZ;
    }

    /** @returns {number} Size of each voxel in world units. */
    get voxelResolution() {
        return this._voxelResolution;
    }

    /** @returns {number} Voxels per leaf dimension (always 4). */
    get leafSize() {
        return this._leafSize;
    }

    /** @returns {number} Maximum tree depth (number of octree levels above the leaf level). */
    get treeDepth() {
        return this._treeDepth;
    }

    /** @returns {Uint32Array} Flat Laine-Karras node array (read-only access for GPU upload). */
    get nodes() {
        return this._nodes;
    }

    /** @returns {Uint32Array} Leaf voxel masks: pairs of (lo, hi) Uint32 per mixed leaf. */
    get leafData() {
        return this._leafData;
    }

    /**
     * Normal of the surface at a point a ray hit, facing back along the ray. The result is one
     * of nine axis and 45-degree directions, and is a shared object: copy it before the next call.
     *
     * @param {number} x - Hit point X.
     * @param {number} y - Hit point Y.
     * @param {number} z - Hit point Z.
     * @param {number} rdx - Ray direction X.
     * @param {number} rdy - Ray direction Y.
     * @param {number} rdz - Ray direction Z.
     * @returns {{nx: number, ny: number, nz: number}} The unit normal.
     */
    querySurfaceNormal(x, y, z, rdx, rdy, rdz) {
        const nudge = this._voxelResolution * 0.25;
        const ix = Math.floor((x + Math.sign(rdx) * nudge - this._gridMinX) / this._voxelResolution);
        const iy = Math.floor((y + Math.sign(rdy) * nudge - this._gridMinY) / this._voxelResolution);
        const iz = Math.floor((z + Math.sign(rdz) * nudge - this._gridMinZ) / this._voxelResolution);

        const result = this._normalResult;

        let bestScore = -1;
        let bestNx = 0;
        let bestNy = 1;
        let bestNz = 0;

        for (let c = 0; c < SURFACE_CANDIDATES.length; c++) {
            const cand = SURFACE_CANDIDATES[c];
            const dx = cand[0];
            const dy = cand[1];
            const dz = cand[2];

            const dot = rdx * dx + rdy * dy + rdz * dz;
            if (Math.abs(dot) < 1e-6) continue;

            const sign = dot < 0 ? 1 : -1;
            const sx = dx * sign;
            const sy = dy * sign;
            const sz = dz * sign;

            const score = scoreSurfaceCandidate(
                this,
                ix,
                iy,
                iz,
                sx,
                sy,
                sz,
                cand[3],
                cand[4],
                cand[5],
                cand[6],
                cand[7],
                cand[8]
            );

            if (score > bestScore) {
                bestScore = score;
                const mag = Math.abs(dx) + Math.abs(dy) + Math.abs(dz) > 1 ? INV_SQRT2 : 1;
                bestNx = sx * mag;
                bestNy = sy * mag;
                bestNz = sz * mag;
            }
        }

        result.nx = bestNx;
        result.ny = bestNy;
        result.nz = bestNz;
        return result;
    }

    /**
     * First hit along a ray. A ray that starts inside solid geometry hits at its origin, unless
     * `exitSolid` is set: then it hits where it leaves that geometry, marked `exit`, or nothing
     * if it never does. Only voxels are hit: a ray ends without a hit where it leaves the grid,
     * and one that starts outside sees nothing until it enters.
     *
     * @param {number} ox - Origin X.
     * @param {number} oy - Origin Y.
     * @param {number} oz - Origin Z.
     * @param {number} dx - Direction X (unit length, so that distances are metres).
     * @param {number} dy - Direction Y.
     * @param {number} dz - Direction Z.
     * @param {number} maxDist - Reach of the ray.
     * @param {boolean} [exitSolid] - Report where a ray that starts inside solid leaves it.
     * @returns {RayHit | null} The hit point, or null.
     */
    queryRay(ox, oy, oz, dx, dy, dz, maxDist, exitSolid = false) {
        if (this._nodes.length === 0) {
            return null;
        }

        const res = this._voxelResolution;
        const gMinX = this._gridMinX;
        const gMinY = this._gridMinY;
        const gMinZ = this._gridMinZ;
        const gMaxX = gMinX + this._numVoxelsX * res;
        const gMaxY = gMinY + this._numVoxelsY * res;
        const gMaxZ = gMinZ + this._numVoxelsZ * res;

        const EPS = 1e-12;

        // Ray-AABB slab intersection to find the range [tNear, tFar]
        let tNear = 0;
        let tFar = maxDist;

        if (Math.abs(dx) > EPS) {
            let t1 = (gMinX - ox) / dx;
            let t2 = (gMaxX - ox) / dx;
            if (t1 > t2) {
                const tmp = t1;
                t1 = t2;
                t2 = tmp;
            }
            if (t1 > tNear) {
                tNear = t1;
            }
            tFar = Math.min(tFar, t2);
            if (tNear > tFar) return null;
        } else if (ox < gMinX || ox >= gMaxX) {
            return null;
        }

        if (Math.abs(dy) > EPS) {
            let t1 = (gMinY - oy) / dy;
            let t2 = (gMaxY - oy) / dy;
            if (t1 > t2) {
                const tmp = t1;
                t1 = t2;
                t2 = tmp;
            }
            if (t1 > tNear) {
                tNear = t1;
            }
            tFar = Math.min(tFar, t2);
            if (tNear > tFar) return null;
        } else if (oy < gMinY || oy >= gMaxY) {
            return null;
        }

        if (Math.abs(dz) > EPS) {
            let t1 = (gMinZ - oz) / dz;
            let t2 = (gMaxZ - oz) / dz;
            if (t1 > t2) {
                const tmp = t1;
                t1 = t2;
                t2 = tmp;
            }
            if (t1 > tNear) {
                tNear = t1;
            }
            tFar = Math.min(tFar, t2);
            if (tNear > tFar) return null;
        } else if (oz < gMinZ || oz >= gMaxZ) {
            return null;
        }

        // Entry point on the grid AABB (or origin if already inside)
        const entryX = ox + dx * tNear;
        const entryY = oy + dy * tNear;
        const entryZ = oz + dz * tNear;

        // Convert to voxel indices, clamping to valid range for boundary cases
        let ix = Math.max(0, Math.min(Math.floor((entryX - gMinX) / res), this._numVoxelsX - 1));
        let iy = Math.max(0, Math.min(Math.floor((entryY - gMinY) / res), this._numVoxelsY - 1));
        let iz = Math.max(0, Math.min(Math.floor((entryZ - gMinZ) / res), this._numVoxelsZ - 1));

        // DDA setup
        const stepX = dx > 0 ? 1 : dx < 0 ? -1 : 0;
        const stepY = dy > 0 ? 1 : dy < 0 ? -1 : 0;
        const stepZ = dz > 0 ? 1 : dz < 0 ? -1 : 0;

        const invDx = Math.abs(dx) > EPS ? 1.0 / dx : 0;
        const invDy = Math.abs(dy) > EPS ? 1.0 / dy : 0;
        const invDz = Math.abs(dz) > EPS ? 1.0 / dz : 0;

        let tMaxX = Math.abs(dx) > EPS ? (gMinX + (ix + (dx > 0 ? 1 : 0)) * res - ox) * invDx : Infinity;
        let tMaxY = Math.abs(dy) > EPS ? (gMinY + (iy + (dy > 0 ? 1 : 0)) * res - oy) * invDy : Infinity;
        let tMaxZ = Math.abs(dz) > EPS ? (gMinZ + (iz + (dz > 0 ? 1 : 0)) * res - oz) * invDz : Infinity;

        const tDeltaX = Math.abs(dx) > EPS ? res * Math.abs(invDx) : Infinity;
        const tDeltaY = Math.abs(dy) > EPS ? res * Math.abs(invDy) : Infinity;
        const tDeltaZ = Math.abs(dz) > EPS ? res * Math.abs(invDz) : Infinity;

        let currentT = tNear;
        const maxSteps = this._numVoxelsX + this._numVoxelsY + this._numVoxelsZ;

        // a ray from inside solid looks for the first free voxel instead, where it leaves
        const inside = exitSolid && tNear === 0 && this.isVoxelSolid(ix, iy, iz);

        for (let step = 0; step < maxSteps; step++) {
            if (this.isVoxelSolid(ix, iy, iz) !== inside) {
                return {
                    x: ox + dx * currentT,
                    y: oy + dy * currentT,
                    z: oz + dz * currentT,
                    exit: inside
                };
            }

            // Advance along the axis with the smallest tMax
            if (tMaxX < tMaxY) {
                if (tMaxX < tMaxZ) {
                    currentT = tMaxX;
                    ix += stepX;
                    tMaxX += tDeltaX;
                } else {
                    currentT = tMaxZ;
                    iz += stepZ;
                    tMaxZ += tDeltaZ;
                }
            } else if (tMaxY < tMaxZ) {
                currentT = tMaxY;
                iy += stepY;
                tMaxY += tDeltaY;
            } else {
                currentT = tMaxZ;
                iz += stepZ;
                tMaxZ += tDeltaZ;
            }

            const outside =
                ix < 0 ||
                iy < 0 ||
                iz < 0 ||
                ix >= this._numVoxelsX ||
                iy >= this._numVoxelsY ||
                iz >= this._numVoxelsZ;

            // past the grid there is nothing to stand in, so a ray inside solid that reaches the
            // grid's edge has not left geometry (upstream reports an exit there)
            if (outside || currentT > maxDist) {
                return null;
            }
        }

        return null;
    }

    /**
     * Push a sphere out of the geometry it overlaps. Space outside the grid counts as geometry:
     * a sphere inside the grid is kept inside by its faces, and one outside overlaps wherever
     * it is, with a push that does not necessarily lead in.
     *
     * @param {number} cx - Sphere centre X.
     * @param {number} cy - Sphere centre Y.
     * @param {number} cz - Sphere centre Z.
     * @param {number} radius - Sphere radius.
     * @param {PushOut} out - Receives the displacement that frees the sphere, when it overlaps.
     * @returns {boolean} True if the sphere overlaps geometry; false leaves `out` untouched.
     */
    querySphere(cx, cy, cz, radius, out) {
        return resolveIterative(
            cx,
            cy,
            cz,
            (rx, ry, rz, push) => this.resolveDeepestPenetration(rx, ry, rz, radius, push),
            this._constraintNormals,
            this._push,
            out
        );
    }

    /**
     * Push an upright capsule out of the geometry it overlaps. The capsule is the segment from
     * (cx, cy - halfHeight, cz) to (cx, cy + halfHeight, cz) swept by `radius`. Space outside
     * the grid counts as geometry, as for querySphere.
     *
     * @param {number} cx - Capsule centre X.
     * @param {number} cy - Capsule centre Y.
     * @param {number} cz - Capsule centre Z.
     * @param {number} halfHeight - Half the length of the capsule's inner segment.
     * @param {number} radius - Capsule radius.
     * @param {PushOut} out - Receives the displacement that frees the capsule, when it overlaps.
     * @returns {boolean} True if the capsule overlaps geometry; false leaves `out` untouched.
     */
    queryCapsule(cx, cy, cz, halfHeight, radius, out) {
        return resolveIterative(
            cx,
            cy,
            cz,
            (rx, ry, rz, push) => this.resolveDeepestPenetrationCapsule(rx, ry, rz, halfHeight, radius, push),
            this._constraintNormals,
            this._push,
            out
        );
    }

    /**
     * Find the single deepest penetrating voxel for the given sphere.
     *
     * @param {number} cx - Sphere center X.
     * @param {number} cy - Sphere center Y.
     * @param {number} cz - Sphere center Z.
     * @param {number} radius - Sphere radius.
     * @param {PushOut} out - Receives the push-out vector on success.
     * @returns {boolean} True if a penetrating voxel was found.
     * @private
     */
    resolveDeepestPenetration(cx, cy, cz, radius, out) {
        const { voxelResolution, gridMinX, gridMinY, gridMinZ } = this;
        const radiusSq = radius * radius;

        // Compute bounding box of the sphere in voxel indices
        const ixMin = Math.floor((cx - radius - gridMinX) / voxelResolution);
        const iyMin = Math.floor((cy - radius - gridMinY) / voxelResolution);
        const izMin = Math.floor((cz - radius - gridMinZ) / voxelResolution);
        const ixMax = Math.floor((cx + radius - gridMinX) / voxelResolution);
        const iyMax = Math.floor((cy + radius - gridMinY) / voxelResolution);
        const izMax = Math.floor((cz + radius - gridMinZ) / voxelResolution);

        let bestPushX = 0;
        let bestPushY = 0;
        let bestPushZ = 0;
        let bestPenetration = PENETRATION_EPSILON;
        let found = false;

        for (let iz = izMin; iz <= izMax; iz++) {
            for (let iy = iyMin; iy <= iyMax; iy++) {
                for (let ix = ixMin; ix <= ixMax; ix++) {
                    if (!this.blocksShape(ix, iy, iz)) {
                        continue;
                    }

                    // Compute the world-space AABB of this voxel
                    const vMinX = gridMinX + ix * voxelResolution;
                    const vMinY = gridMinY + iy * voxelResolution;
                    const vMinZ = gridMinZ + iz * voxelResolution;
                    const vMaxX = vMinX + voxelResolution;
                    const vMaxY = vMinY + voxelResolution;
                    const vMaxZ = vMinZ + voxelResolution;

                    // Find the nearest point on the voxel AABB to the sphere center
                    const nearX = Math.max(vMinX, Math.min(cx, vMaxX));
                    const nearY = Math.max(vMinY, Math.min(cy, vMaxY));
                    const nearZ = Math.max(vMinZ, Math.min(cz, vMaxZ));

                    // Vector from nearest point to sphere center
                    const dx = cx - nearX;
                    const dy = cy - nearY;
                    const dz = cz - nearZ;
                    const distSq = dx * dx + dy * dy + dz * dz;

                    if (distSq >= radiusSq) {
                        continue;
                    }

                    let px;
                    let py;
                    let pz;
                    let penetration;

                    if (distSq > 1e-12) {
                        // Center is outside the voxel: push radially outward
                        const dist = Math.sqrt(distSq);
                        penetration = radius - dist;
                        const invDist = 1.0 / dist;
                        px = dx * invDist * penetration;
                        py = dy * invDist * penetration;
                        pz = dz * invDist * penetration;
                    } else {
                        // Center is inside the voxel: push to nearest face + radius
                        // so the sphere surface ends up flush with the face
                        const distNegX = cx - vMinX;
                        const distPosX = vMaxX - cx;
                        const distNegY = cy - vMinY;
                        const distPosY = vMaxY - cy;
                        const distNegZ = cz - vMinZ;
                        const distPosZ = vMaxZ - cz;

                        const escapeX = distNegX < distPosX ? -(distNegX + radius) : distPosX + radius;
                        const escapeY = distNegY < distPosY ? -(distNegY + radius) : distPosY + radius;
                        const escapeZ = distNegZ < distPosZ ? -(distNegZ + radius) : distPosZ + radius;

                        const absX = Math.abs(escapeX);
                        const absY = Math.abs(escapeY);
                        const absZ = Math.abs(escapeZ);

                        px = 0;
                        py = 0;
                        pz = 0;
                        if (absX <= absY && absX <= absZ) {
                            px = escapeX;
                            penetration = absX;
                        } else if (absY <= absZ) {
                            py = escapeY;
                            penetration = absY;
                        } else {
                            pz = escapeZ;
                            penetration = absZ;
                        }
                    }

                    if (penetration > bestPenetration) {
                        bestPenetration = penetration;
                        bestPushX = px;
                        bestPushY = py;
                        bestPushZ = pz;
                        found = true;
                    }
                }
            }
        }

        if (found) {
            out.x = bestPushX;
            out.y = bestPushY;
            out.z = bestPushZ;
        }

        return found;
    }

    /**
     * Find the single deepest penetrating voxel for the given vertical capsule.
     * The capsule is a line segment from (cx, cy - halfHeight, cz) to (cx, cy + halfHeight, cz)
     * swept by radius. For each voxel, the closest point on the segment to the AABB is found,
     * then a sphere-AABB penetration test is performed from that point.
     *
     * @param {number} cx - Capsule center X.
     * @param {number} cy - Capsule center Y.
     * @param {number} cz - Capsule center Z.
     * @param {number} halfHeight - Half-height of the capsule's inner line segment.
     * @param {number} radius - Capsule radius.
     * @param {PushOut} out - Receives the push-out vector on success.
     * @returns {boolean} True if a penetrating voxel was found.
     * @private
     */
    resolveDeepestPenetrationCapsule(cx, cy, cz, halfHeight, radius, out) {
        const { voxelResolution, gridMinX, gridMinY, gridMinZ } = this;
        const radiusSq = radius * radius;

        const segBottomY = cy - halfHeight;
        const segTopY = cy + halfHeight;

        // Compute bounding box of the capsule in voxel indices
        const ixMin = Math.floor((cx - radius - gridMinX) / voxelResolution);
        const iyMin = Math.floor((segBottomY - radius - gridMinY) / voxelResolution);
        const izMin = Math.floor((cz - radius - gridMinZ) / voxelResolution);
        const ixMax = Math.floor((cx + radius - gridMinX) / voxelResolution);
        const iyMax = Math.floor((segTopY + radius - gridMinY) / voxelResolution);
        const izMax = Math.floor((cz + radius - gridMinZ) / voxelResolution);

        let bestPushX = 0;
        let bestPushY = 0;
        let bestPushZ = 0;
        let bestPenetration = PENETRATION_EPSILON;
        let found = false;

        for (let iz = izMin; iz <= izMax; iz++) {
            for (let iy = iyMin; iy <= iyMax; iy++) {
                for (let ix = ixMin; ix <= ixMax; ix++) {
                    if (!this.blocksShape(ix, iy, iz)) {
                        continue;
                    }

                    // Compute the world-space AABB of this voxel
                    const vMinX = gridMinX + ix * voxelResolution;
                    const vMinY = gridMinY + iy * voxelResolution;
                    const vMinZ = gridMinZ + iz * voxelResolution;
                    const vMaxX = vMinX + voxelResolution;
                    const vMaxY = vMinY + voxelResolution;
                    const vMaxZ = vMinZ + voxelResolution;

                    // Find the closest Y on the capsule segment to this AABB.
                    // For a vertical segment, X and Z are fixed so we only optimize Y.
                    let segY;
                    if (segTopY < vMinY) {
                        // segment entirely below AABB
                        segY = segTopY;
                    } else if (segBottomY > vMaxY) {
                        // segment entirely above AABB
                        segY = segBottomY;
                    } else {
                        // ranges overlap - pick segment Y closest to AABB center
                        const aabbCenterY = (vMinY + vMaxY) * 0.5;
                        segY = Math.max(segBottomY, Math.min(segTopY, aabbCenterY));
                    }

                    // Now do sphere-AABB penetration from (cx, segY, cz)
                    const nearX = Math.max(vMinX, Math.min(cx, vMaxX));
                    const nearY = Math.max(vMinY, Math.min(segY, vMaxY));
                    const nearZ = Math.max(vMinZ, Math.min(cz, vMaxZ));

                    // Vector from nearest point to sphere center on segment
                    const dx = cx - nearX;
                    const dy = segY - nearY;
                    const dz = cz - nearZ;
                    const distSq = dx * dx + dy * dy + dz * dz;

                    if (distSq >= radiusSq) {
                        continue;
                    }

                    let px;
                    let py;
                    let pz;
                    let penetration;

                    if (distSq > 1e-12) {
                        // Sphere center is outside the voxel: push radially outward
                        const dist = Math.sqrt(distSq);
                        penetration = radius - dist;
                        const invDist = 1.0 / dist;
                        px = dx * invDist * penetration;
                        py = dy * invDist * penetration;
                        pz = dz * invDist * penetration;
                    } else {
                        // Segment point is inside the voxel: push to nearest face + radius
                        // so the capsule surface ends up flush with the face
                        const distNegX = cx - vMinX;
                        const distPosX = vMaxX - cx;
                        const distNegY = segY - vMinY;
                        const distPosY = vMaxY - segY;
                        const distNegZ = cz - vMinZ;
                        const distPosZ = vMaxZ - cz;

                        const escapeX = distNegX < distPosX ? -(distNegX + radius) : distPosX + radius;
                        const escapeY = distNegY < distPosY ? -(distNegY + radius) : distPosY + radius;
                        const escapeZ = distNegZ < distPosZ ? -(distNegZ + radius) : distPosZ + radius;

                        const absX = Math.abs(escapeX);
                        const absY = Math.abs(escapeY);
                        const absZ = Math.abs(escapeZ);

                        px = 0;
                        py = 0;
                        pz = 0;
                        if (absX <= absY && absX <= absZ) {
                            px = escapeX;
                            penetration = absX;
                        } else if (absY <= absZ) {
                            py = escapeY;
                            penetration = absY;
                        } else {
                            pz = escapeZ;
                            penetration = absZ;
                        }
                    }

                    if (penetration > bestPenetration) {
                        bestPenetration = penetration;
                        bestPushX = px;
                        bestPushY = py;
                        bestPushZ = pz;
                        found = true;
                    }
                }
            }
        }

        if (found) {
            out.x = bestPushX;
            out.y = bestPushY;
            out.z = bestPushZ;
        }

        return found;
    }

    /**
     * Whether a block lies beyond the cube the octree spans. Not in upstream.
     *
     * The descent below reads only the low `treeDepth` bits of a block's coordinates, so a block
     * beyond the tree's reach would be read as the block those bits name, deep inside the tree.
     * splat-transform writes a shallower tree than the grid needs when everything occupied sits
     * in the grid's low corner, and nothing is occupied beyond the tree then, so such a block is
     * empty. Its own pipeline crops the grid to what is occupied, which leaves no such block; a
     * grid written without that crop has them.
     *
     * @param {number} bx - Block X index.
     * @param {number} by - Block Y index.
     * @param {number} bz - Block Z index.
     * @returns {boolean} True if the block is outside the tree.
     * @private
     */
    _beyondTree(bx, by, bz) {
        // treeDepth is at most 17 (splat-transform's Morton limit), so the shift cannot wrap
        return (bx | by | bz) >>> this._treeDepth !== 0;
    }

    /**
     * Whether a voxel stops a sphere or a capsule: it is solid, or it is outside the grid. Not in
     * upstream, where outside is empty. The grid is the collision area; see the top of this file.
     *
     * @param {number} ix - Global voxel X index.
     * @param {number} iy - Global voxel Y index.
     * @param {number} iz - Global voxel Z index.
     * @returns {boolean} True if a shape cannot be there.
     */
    blocksShape(ix, iy, iz) {
        return (
            ix < 0 ||
            iy < 0 ||
            iz < 0 ||
            ix >= this._numVoxelsX ||
            iy >= this._numVoxelsY ||
            iz >= this._numVoxelsZ ||
            this.isVoxelSolid(ix, iy, iz)
        );
    }

    /**
     * Test whether a voxel at the given grid indices is solid in the file. A voxel outside the
     * grid is not: this reads the data, and `blocksShape` adds the rule for outside.
     *
     * @param {number} ix - Global voxel X index.
     * @param {number} iy - Global voxel Y index.
     * @param {number} iz - Global voxel Z index.
     * @returns {boolean} True if the voxel is solid.
     */
    isVoxelSolid(ix, iy, iz) {
        if (
            this.nodes.length === 0 ||
            ix < 0 ||
            iy < 0 ||
            iz < 0 ||
            ix >= this.numVoxelsX ||
            iy >= this.numVoxelsY ||
            iz >= this.numVoxelsZ
        ) {
            return false;
        }

        const { leafSize, treeDepth } = this;

        // Convert voxel indices to block coordinates
        const blockX = Math.floor(ix / leafSize);
        const blockY = Math.floor(iy / leafSize);
        const blockZ = Math.floor(iz / leafSize);

        if (this._beyondTree(blockX, blockY, blockZ)) {
            return false;
        }

        // Traverse octree from root to leaf
        let nodeIndex = 0;

        for (let level = treeDepth - 1; level >= 0; level--) {
            const node = this.nodes[nodeIndex] >>> 0;

            // Check for solid leaf sentinel first (has nonzero high byte)
            if (node === SOLID_LEAF_MARKER) {
                return true;
            }

            const childMask = (node >>> 24) & 0xff;

            // If childMask is 0, this is a mixed leaf node
            if (childMask === 0) {
                return this.checkLeafByIndex(node, ix, iy, iz);
            }

            // Determine which octant the block falls into at this level
            const bitX = (blockX >>> level) & 1;
            const bitY = (blockY >>> level) & 1;
            const bitZ = (blockZ >>> level) & 1;
            const octant = (bitZ << 2) | (bitY << 1) | bitX;

            // Check if this octant has a child
            if ((childMask & (1 << octant)) === 0) {
                return false;
            }

            // Calculate child offset using popcount of lower bits
            const baseOffset = node & 0x00ffffff;
            const prefix = (1 << octant) - 1;
            const childOffset = popcount(childMask & prefix);
            nodeIndex = baseOffset + childOffset;
        }

        // We've reached the leaf level
        const node = this.nodes[nodeIndex] >>> 0;
        if (node === SOLID_LEAF_MARKER) {
            return true;
        }
        return this.checkLeafByIndex(node, ix, iy, iz);
    }

    /**
     * Read a whole block of voxels (leafSize on a side) with one descent of the tree, for scanning
     * a region faster than isVoxelSolid can voxel by voxel.
     *
     * @param {number} bx - Block X index (the voxel index over leafSize).
     * @param {number} by - Block Y index.
     * @param {number} bz - Block Z index.
     * @param {Uint32Array} out - Receives the block's 64-bit solid mask as (lo, hi), bit z * 16 + y * 4 + x.
     */
    readBlock(bx, by, bz, out) {
        out[0] = 0;
        out[1] = 0;
        const { leafSize, treeDepth, nodes, leafData } = this;
        if (
            nodes.length === 0 ||
            bx < 0 ||
            by < 0 ||
            bz < 0 ||
            bx * leafSize >= this.numVoxelsX ||
            by * leafSize >= this.numVoxelsY ||
            bz * leafSize >= this.numVoxelsZ ||
            this._beyondTree(bx, by, bz)
        ) {
            return;
        }

        let nodeIndex = 0;
        for (let level = treeDepth - 1; level >= -1; level--) {
            const node = nodes[nodeIndex] >>> 0;
            if (node === SOLID_LEAF_MARKER) {
                out[0] = 0xffffffff;
                out[1] = 0xffffffff;
                return;
            }
            const childMask = (node >>> 24) & 0xff;
            if (childMask === 0 || level < 0) {
                const leafDataIndex = node & 0x00ffffff;
                out[0] = leafData[leafDataIndex * 2];
                out[1] = leafData[leafDataIndex * 2 + 1];
                return;
            }
            const octant = (((bz >>> level) & 1) << 2) | (((by >>> level) & 1) << 1) | ((bx >>> level) & 1);
            if ((childMask & (1 << octant)) === 0) {
                return;
            }
            nodeIndex = (node & 0x00ffffff) + popcount(childMask & ((1 << octant) - 1));
        }
    }

    /**
     * Check a mixed leaf node using voxel grid indices.
     * The solid leaf sentinel must be checked before calling this method.
     *
     * @param {number} node - The mixed leaf node value (lower 24 bits = leafData index).
     * @param {number} ix - Global voxel X index.
     * @param {number} iy - Global voxel Y index.
     * @param {number} iz - Global voxel Z index.
     * @returns {boolean} True if the voxel is solid.
     * @private
     */
    checkLeafByIndex(node, ix, iy, iz) {
        const leafDataIndex = node & 0x00ffffff;

        // Compute voxel coordinates within the 4x4x4 block
        const vx = ix & 3;
        const vy = iy & 3;
        const vz = iz & 3;

        // Bit index within the 64-bit mask: z * 16 + y * 4 + x
        const bitIndex = vz * 16 + vy * 4 + vx;

        // Read the appropriate 32-bit word (lo or hi)
        if (bitIndex < 32) {
            const lo = this.leafData[leafDataIndex * 2] >>> 0;
            return ((lo >>> bitIndex) & 1) === 1;
        }
        const hi = this.leafData[leafDataIndex * 2 + 1] >>> 0;
        return ((hi >>> (bitIndex - 32)) & 1) === 1;
    }
}

// ============================================================================
// Loading (not in upstream, which fetches the two files and trusts them)
// ============================================================================

/** Deepest tree splat-transform writes: its Morton codes hold 17 bits per axis. */
const MAX_TREE_DEPTH = 17;

/**
 * @param {unknown} value - Candidate bounds corner.
 * @returns {boolean} True for an array of three finite numbers.
 */
const isPoint = value => Array.isArray(value) && value.length === 3 && value.every(Number.isFinite);

/**
 * Check that every node the queries can reach points inside the arrays. A truncated or
 * mismatched file would otherwise read `undefined` and answer "empty" where there is geometry.
 * One pass over the nodes, once per load.
 *
 * @param {Uint32Array} nodes - Node array.
 * @param {number} leafCount - Number of (lo, hi) mask pairs.
 * @param {number} treeDepth - Levels above the leaf blocks.
 */
function validateTree(nodes, leafCount, treeDepth) {
    if (nodes.length === 0) return;
    // Each node's children follow it, so one forward pass sees every parent before its children.
    // level[i] is how many levels of children node i may still have, or -1 if nothing reaches it.
    const level = new Int8Array(nodes.length).fill(-1);
    level[0] = treeDepth;
    for (let i = 0; i < nodes.length; i++) {
        const remaining = level[i];
        if (remaining < 0) throw new Error(`Voxel collision data is damaged: node ${i} is not part of the tree.`);
        const node = nodes[i] >>> 0;
        if (node === SOLID_LEAF_MARKER) continue;
        const childMask = node >>> 24;
        const offset = node & 0x00ffffff;
        if (childMask === 0) {
            // The leaf's mask is indexed by the low two bits of a voxel's coordinates, which is
            // right only for a block at the bottom level.
            if (remaining !== 0) throw new Error(`Voxel collision data is damaged: leaf node ${i} is above the leaf level.`);
            if (offset >= leafCount) throw new Error(`Voxel collision data is damaged: node ${i} names leaf ${offset} of ${leafCount}.`);
            continue;
        }
        if (remaining === 0) throw new Error(`Voxel collision data is damaged: node ${i} is deeper than the tree depth ${treeDepth}.`);
        const count = popcount(childMask);
        if (offset <= i || offset + count > nodes.length) {
            throw new Error(`Voxel collision data is damaged: node ${i} names children ${offset} to ${offset + count - 1} of ${nodes.length}.`);
        }
        for (let c = 0; c < count; c++) {
            if (level[offset + c] >= 0) throw new Error(`Voxel collision data is damaged: node ${offset + c} has two parents.`);
            level[offset + c] = remaining - 1;
        }
    }
}

/**
 * Build a VoxelCollision from the two files of a voxel octree, after checking that they are a
 * format this reader understands and that they belong together.
 *
 * Only versions 1.1 to 1.x are read. Version 1.0 stored X and Y negated, which upstream handles
 * with an adapter that is not ported: collision in that frame must be generated again.
 *
 * @param {VoxelMetadata} metadata - Parsed contents of the .voxel.json file.
 * @param {ArrayBuffer | ArrayBufferView} data - Contents of the .voxel.bin file: `nodeCount`
 * little-endian uint32 nodes, then `leafDataCount` uint32 leaf words. The bytes are copied.
 * @returns {VoxelCollision} The collider.
 * @throws {Error} With a message naming what is wrong, if the files cannot be used.
 */
function parseVoxelCollision(metadata, data) {
    const fail = (/** @type {string} */ reason) => new Error(`Voxel collision cannot be read: ${reason}`);
    if (!metadata || typeof metadata !== 'object') throw fail('the metadata is not an object.');

    const version = /^(\d+)\.(\d+)$/.exec(typeof metadata.version === 'string' ? metadata.version : '');
    if (!version) throw fail(`the version ${JSON.stringify(metadata.version)} is not of the form "1.1".`);
    if (Number(version[1]) !== 1 || Number(version[2]) < 1) {
        throw fail(`version ${metadata.version} is not supported; this reads 1.1 and later 1.x files.`);
    }

    const bounds = metadata.gridBounds;
    if (!bounds || !isPoint(bounds.min) || !isPoint(bounds.max)) throw fail('gridBounds is not a pair of three finite numbers.');
    const res = metadata.voxelResolution;
    if (!Number.isFinite(res) || res <= 0) throw fail(`the voxel resolution ${res} is not a positive number.`);
    if (metadata.leafSize !== 4) throw fail(`the leaf size ${metadata.leafSize} is not 4.`);
    const depth = metadata.treeDepth;
    if (!Number.isInteger(depth) || depth < 1 || depth > MAX_TREE_DEPTH) throw fail(`the tree depth ${depth} is not a whole number from 1 to ${MAX_TREE_DEPTH}.`);
    for (let axis = 0; axis < 3; axis++) {
        const voxels = (bounds.max[axis] - bounds.min[axis]) / res;
        if (!(voxels >= 0.5) || Math.round(voxels) > 4 * 2 ** MAX_TREE_DEPTH) throw fail(`gridBounds spans ${voxels} voxels on axis ${'xyz'[axis]}.`);
    }

    const { nodeCount, leafDataCount } = metadata;
    if (!Number.isInteger(nodeCount) || nodeCount < 0 || !Number.isInteger(leafDataCount) || leafDataCount < 0) {
        throw fail(`nodeCount ${nodeCount} and leafDataCount ${leafDataCount} are not whole numbers.`);
    }
    if (leafDataCount % 2 !== 0) throw fail(`leafDataCount ${leafDataCount} is odd; each leaf has two words.`);

    const view = ArrayBuffer.isView(data);
    if (!view && !(data instanceof ArrayBuffer)) throw fail('the binary data is not an ArrayBuffer or a typed array.');
    const buffer = view ? data.buffer : data;
    const start = view ? data.byteOffset : 0;
    const length = data.byteLength;
    const expected = (nodeCount + leafDataCount) * 4;
    // An exact match, not just enough bytes: the two files are saved separately, and a .bin
    // from another generation than its .json is most likely a different size.
    if (length !== expected) {
        throw fail(`the binary file is ${length} bytes, and its metadata describes ${expected} (${nodeCount} nodes and ${leafDataCount} leaf words).`);
    }

    // slice copies, so the collider does not keep a download or a pooled Node Buffer alive, and
    // the copy starts on a 4-byte boundary whatever the view's offset was. The words are read in
    // the machine's byte order, which is little-endian wherever the Studio and its tours run.
    const nodes = new Uint32Array(buffer.slice(start, start + nodeCount * 4));
    const leafData = new Uint32Array(buffer.slice(start + nodeCount * 4, start + expected));
    try {
        validateTree(nodes, leafDataCount / 2, depth);
    } catch (error) {
        throw fail(error instanceof Error ? error.message : String(error));
    }

    return new VoxelCollision(metadata, nodes, leafData);
}

export { VoxelCollision, parseVoxelCollision, resolveIterative, PENETRATION_EPSILON, SOLID_LEAF_MARKER };
