// SPDX-License-Identifier: MIT
// Copyright (c) 2011-2026 PlayCanvas Ltd.
// Modelled on SuperSplat Viewer v1.44.0, commit 1f3e986b3278fb66b089d174df0319e42405ed14:
//   https://github.com/playcanvas/supersplat-viewer/blob/1f3e986b3278fb66b089d174df0319e42405ed14/src/cameras/sphere-mover.ts
//   https://github.com/playcanvas/supersplat-viewer/blob/1f3e986b3278fb66b089d174df0319e42405ed14/src/collision/find-spawn.ts
//   https://github.com/playcanvas/supersplat-viewer/blob/1f3e986b3278fb66b089d174df0319e42405ed14/src/cameras/fly-controller.ts (the hold)
// Local changes: no engine types (plain numbers in and out); a move is divided
// into short parts so that fast motion cannot pass through thin geometry; a
// push-out leaves the sweep's skin of clearance; the hold that upstream's fly
// controller keeps around its mover lives here. The MIT notice that covers
// upstream's code is in licenses/SuperSplat-Viewer-LICENSE.txt.

// Free fly on voxel collision: a sphere that moves by the displacement asked
// for, stops at surfaces and slides along them. No gravity, no floor.
// Coordinates are the voxel file's frame: metres, Y up.
//
// The sphere stays inside the voxel grid, which is the authored collision
// area: the collision's sphere query treats space outside the grid as solid,
// so the grid's faces stop the sphere like any wall, the open top included.
// The sweep's rays do not see a face, so the sphere reaches it by up to one
// part of a move and the push-out sets it back, which is a slide along it.

import { PENETRATION_EPSILON } from './collision.mjs';

/** @typedef {import('./collision.mjs').VoxelCollision} VoxelCollision */
/** @typedef {{x: number, y: number, z: number}} Point */

/** Small clearance that keeps the sphere from resting exactly on a collision surface */
const COLLISION_SKIN = 1e-3;

/** Maximum surface planes to slide along in one part of a move */
const MAX_SLIDE_ITERATIONS = 3;

const MIN_MOVE_SQ = 1e-10;
const INV_SQRT2 = 1 / Math.sqrt(2);

/**
 * Longest part of a move, in sphere radii. The sweep below sees geometry only along nine rays,
 * and a hole or a pole smaller than their spacing slips between them; the push-out that follows
 * sends the sphere back the way it came as long as its centre has not passed the surface, which
 * a part shorter than the radius guarantees.
 */
const MAX_PART_RADII = 0.5;

/**
 * Most parts one move is divided into. A longer move is cut short rather than taken in longer
 * parts, which could skip a wall. At the default radius this allows 25 m in one call.
 */
const MAX_PARTS = 256;

/**
 * Reach of findClearSphere, in sphere radii: enough to un-clip a sphere that intersects a
 * surface, not to relocate one deep inside geometry.
 */
const CLEAR_SEARCH_REACH_RADII = 3;

/**
 * Coarsest step of findClearSphere, as a fraction of the radius. The step is a voxel while a
 * voxel is no smaller than this, which it is for a visitor's head at 5 cm voxels; a sphere many
 * voxels across (a visitor scaled up tenfold) is searched in proportion to its size, so that the
 * search stays a few thousand positions whatever the sphere.
 */
const CLEAR_SEARCH_STEP_RADII = 0.25;

/** Scratch block mask for readBlock. */
const blockMask = new Uint32Array(2);

/**
 * Whether a sphere fits at a position: it touches no geometry and lies wholly inside the grid.
 * The same answer as `querySphere` finding nothing, reached by reading the voxels a block at a
 * time and stopping at the first one in the way. A position deep inside geometry is refused
 * after one block, and free space is passed over 64 voxels at a time, which is what makes a
 * search over many positions, or a sphere many voxels across, affordable.
 *
 * @param {VoxelCollision} collision - The scene's collision.
 * @param {number} x - Centre X.
 * @param {number} y - Centre Y.
 * @param {number} z - Centre Z.
 * @param {number} radius - Sphere radius.
 * @returns {boolean} True if the sphere is clear.
 */
export function sphereFits(collision, x, y, z, radius) {
    const res = collision.voxelResolution;
    const minX = collision.gridMinX;
    const minY = collision.gridMinY;
    const minZ = collision.gridMinZ;
    // outside the grid is solid to a sphere, give or take the depth querySphere does not report
    if (
        !(x - radius >= minX - PENETRATION_EPSILON) ||
        !(y - radius >= minY - PENETRATION_EPSILON) ||
        !(z - radius >= minZ - PENETRATION_EPSILON) ||
        !(x + radius <= minX + collision.numVoxelsX * res + PENETRATION_EPSILON) ||
        !(y + radius <= minY + collision.numVoxelsY * res + PENETRATION_EPSILON) ||
        !(z + radius <= minZ + collision.numVoxelsZ * res + PENETRATION_EPSILON)
    ) {
        return false;
    }
    const radiusSq = radius * radius;
    // the voxels the sphere's bounds touch; the clamps only trim a bound that lies on a face
    const x0 = Math.max(0, Math.floor((x - radius - minX) / res));
    const y0 = Math.max(0, Math.floor((y - radius - minY) / res));
    const z0 = Math.max(0, Math.floor((z - radius - minZ) / res));
    const x1 = Math.min(collision.numVoxelsX - 1, Math.floor((x + radius - minX) / res));
    const y1 = Math.min(collision.numVoxelsY - 1, Math.floor((y + radius - minY) / res));
    const z1 = Math.min(collision.numVoxelsZ - 1, Math.floor((z + radius - minZ) / res));

    for (let bz = z0 >> 2; bz <= z1 >> 2; bz++) {
        for (let by = y0 >> 2; by <= y1 >> 2; by++) {
            for (let bx = x0 >> 2; bx <= x1 >> 2; bx++) {
                collision.readBlock(bx, by, bz, blockMask);
                if (blockMask[0] === 0 && blockMask[1] === 0) continue;
                for (let bit = 0; bit < 64; bit++) {
                    if (((blockMask[bit >> 5] >>> (bit & 31)) & 1) === 0) continue;
                    const ix = bx * 4 + (bit & 3);
                    const iy = by * 4 + ((bit >> 2) & 3);
                    const iz = bz * 4 + (bit >> 4);
                    if (ix < x0 || ix > x1 || iy < y0 || iy > y1 || iz < z0 || iz > z1) continue;
                    // distance from the voxel's box to the centre, as resolveDeepestPenetration measures it
                    const vx = minX + ix * res;
                    const vy = minY + iy * res;
                    const vz = minZ + iz * res;
                    const dx = x - Math.max(vx, Math.min(x, vx + res));
                    const dy = y - Math.max(vy, Math.min(y, vy + res));
                    const dz = z - Math.max(vz, Math.min(z, vz + res));
                    const distSq = dx * dx + dy * dy + dz * dz;
                    if (distSq >= radiusSq) continue;
                    if (distSq <= 1e-12 || radius - Math.sqrt(distSq) > PENETRATION_EPSILON) return false;
                }
            }
        }
    }
    return true;
}

/** Rays of the sweep: [offset along tangent, offset along bitangent, is the centre ray]. */
const SWEEP_RAY_OFFSETS = [
    [0, 0, true],
    [1, 0, false],
    [-1, 0, false],
    [0, 1, false],
    [0, -1, false],
    [INV_SQRT2, INV_SQRT2, false],
    [-INV_SQRT2, INV_SQRT2, false],
    [-INV_SQRT2, -INV_SQRT2, false],
    [INV_SQRT2, -INV_SQRT2, false]
];

/** Scratch values. The module is not re-entrant, which single-threaded callers cannot notice. */
const pushOut = { x: 0, y: 0, z: 0 };
const remaining = { x: 0, y: 0, z: 0 };
const sweepHit = { nx: 0, ny: 1, nz: 0, travel: 0 };

/**
 * Find the position nearest to a point where a sphere fits clear of geometry: the point itself,
 * or one within three radii of it. For placing a fly camera that starts clipping a surface.
 * Clear includes inside the grid, since outside it is solid to a sphere.
 *
 * Searches offsets of whole voxels from the point, nearest first. The step is the voxel size on
 * purpose: the positions where a sphere's centre fits are free space shrunk by its radius, which
 * can be a band one voxel wide, and a coarser step walks over it. Only for a sphere more than
 * four voxels in radius is the step a quarter of the radius instead, which keeps the search
 * bounded and can miss such a band.
 *
 * @param {VoxelCollision} collision - The scene's collision.
 * @param {number} x - Wanted centre X.
 * @param {number} y - Wanted centre Y.
 * @param {number} z - Wanted centre Z.
 * @param {number} radius - Sphere radius.
 * @param {number} [reachRadii] - How far to search, in radii. Default 3.
 * @returns {Point | null} A clear centre, or null with none in reach.
 */
export function findClearSphere(collision, x, y, z, radius, reachRadii = CLEAR_SEARCH_REACH_RADII) {
    const step = Math.max(collision.voxelResolution, radius * CLEAR_SEARCH_STEP_RADII);
    const reach = radius * reachRadii;
    const reachSq = reach * reach;
    const maxCells = Math.ceil(reach / step);

    let bestDistSq = Infinity;
    /** @type {Point | null} */
    let best = null;

    for (let r = 0; r <= maxCells; r++) {
        const shellMinDistSq = r * step * (r * step);
        if (shellMinDistSq >= bestDistSq) break;

        for (let dy = -r; dy <= r; dy++) {
            const absDy = dy < 0 ? -dy : dy;
            for (let dz = -r; dz <= r; dz++) {
                const absDz = dz < 0 ? -dz : dz;

                // Enumerate the Chebyshev shell of radius r directly instead of scanning the
                // whole cube and skipping its interior. A row is fully on the shell when dy or dz
                // is already at the extreme; otherwise only its two end cells are, so dx jumps
                // straight across the interior. `full` is always true at r = 0, so the stride is
                // never zero.
                const full = absDy === r || absDz === r;
                const dxStep = full ? 1 : 2 * r;

                for (let dx = -r; dx <= r; dx += dxStep) {
                    const distSq = (dx * dx + dy * dy + dz * dz) * step * step;
                    if (distSq >= bestDistSq || distSq > reachSq) continue;

                    const cx = x + dx * step;
                    const cy = y + dy * step;
                    const cz = z + dz * step;

                    if (!sphereFits(collision, cx, cy, cz, radius)) continue;

                    bestDistSq = distSq;
                    best = { x: cx, y: cy, z: cz };
                }
            }
        }
    }

    return best;
}

/**
 * @typedef {object} FlyerOptions
 * @property {number} [radius] Radius of the sphere around the camera, in metres. Default 0.2.
 */

/**
 * A sphere that flies through voxel collision.
 *
 * `held` mirrors the walker's: collision cannot free a sphere that starts inside geometry, so
 * until the sphere is somewhere it fits it moves freely, and collision takes over once it does.
 * Outside the grid counts as inside geometry: a sphere that starts there flies freely until it
 * has entered the grid, and then stays in.
 */
export class VoxelFlyer {
    /**
     * @param {VoxelCollision | null} collision - The scene's collision, or null if it has not
     * loaded yet (assign `collision` when it has).
     * @param {FlyerOptions} [options] - Size.
     */
    constructor(collision, options = {}) {
        /** @private */
        this._collision = collision;
        /** Radius of the sphere in metres. Assign `collision` again after changing it. */
        this.radius = Number.isFinite(options.radius) && /** @type {number} */ (options.radius) > 0 ? /** @type {number} */ (options.radius) : 0.2;
        /** @private */
        this._position = { x: 0, y: 0, z: 0 };
        /** @private Where the sphere last fitted, to return to if a push-out fails. */
        this._lastClear = { x: 0, y: 0, z: 0 };
        /** @private */
        this._hasLastClear = false;
        /** @private */
        this._held = false;
        this.teleport(0, 0, 0);
    }

    /** @returns {VoxelCollision | null} The collision in use. */
    get collision() {
        return this._collision;
    }

    /**
     * Attach, replace or remove the collision. Whether it engages or is held is decided from
     * where the sphere is now.
     *
     * @param {VoxelCollision | null} value - The scene's collision.
     */
    set collision(value) {
        this._collision = value;
        this._engageOrHold();
    }

    /** @returns {Point} Centre of the sphere. A live object that move and teleport overwrite. */
    get position() {
        return this._position;
    }

    /** @returns {boolean} Whether collision is being ignored because the sphere is inside geometry or outside the grid. */
    get held() {
        return this._held;
    }

    /**
     * Put the sphere's centre at a position, exactly. If it does not fit there, collision is held
     * until it flies somewhere it does. Use `findClearSphere` first to nudge a clipping position.
     *
     * @param {number} x - Centre X.
     * @param {number} y - Centre Y.
     * @param {number} z - Centre Z.
     */
    teleport(x, y, z) {
        this._position.x = x;
        this._position.y = y;
        this._position.z = z;
        this._engageOrHold();
    }

    /**
     * Move by a displacement, stopping at surfaces and sliding along them.
     *
     * @param {number} dx - Displacement along X in metres (velocity times the frame's time).
     * @param {number} dy - Displacement along Y.
     * @param {number} dz - Displacement along Z.
     * @returns {Point} The resolved centre: `position`, a live object.
     */
    move(dx, dy, dz) {
        const position = this._position;
        const collision = this._collision;
        if (!collision) {
            position.x += dx;
            position.y += dy;
            position.z += dz;
            return position;
        }

        const length = Math.hypot(dx, dy, dz);
        if (!(length > 0) || !Number.isFinite(length)) {
            if (!this._held) this._resolve(collision);
            return position;
        }

        const partLength = this.radius * MAX_PART_RADII;
        const parts = Math.min(MAX_PARTS, Math.max(1, Math.ceil(length / partLength)));
        // cut short a move too long for MAX_PARTS; every other move is taken whole
        const scale = Math.min(1, (parts * partLength) / length) / parts;

        for (let i = 0; i < parts; i++) {
            if (this._held) {
                // inside geometry: fly freely, and engage once the sphere fits
                position.x += dx * scale;
                position.y += dy * scale;
                position.z += dz * scale;
                if (this._isClear(collision, position)) {
                    this._held = false;
                    this._setLastClear(collision);
                }
                continue;
            }

            const beforeX = position.x;
            const beforeY = position.y;
            const beforeZ = position.z;
            remaining.x = dx * scale;
            remaining.y = dy * scale;
            remaining.z = dz * scale;
            for (let slide = 0; slide < MAX_SLIDE_ITERATIONS; slide++) {
                if (remaining.x * remaining.x + remaining.y * remaining.y + remaining.z * remaining.z <= MIN_MOVE_SQ) break;
                if (!this._moveAndSlide(collision)) break;
            }
            // A part that went nowhere (the sphere is wedged) would be repeated exactly by every
            // part after it, since each asks for the same move from the same place.
            if (position.x === beforeX && position.y === beforeY && position.z === beforeZ) break;
        }
        return position;
    }

    /**
     * Take `remaining` as far as the sweep allows, then leave in it what is left of the move,
     * turned to run along the surface that was hit.
     *
     * @param {VoxelCollision} collision - The collision.
     * @returns {boolean} True if a surface was hit and there may be motion left to slide.
     * @private
     */
    _moveAndSlide(collision) {
        const position = this._position;
        const distance = Math.hypot(remaining.x, remaining.y, remaining.z);
        const dirX = remaining.x / distance;
        const dirY = remaining.y / distance;
        const dirZ = remaining.z / distance;

        if (!this._querySweep(collision, dirX, dirY, dirZ, distance)) {
            position.x += remaining.x;
            position.y += remaining.y;
            position.z += remaining.z;
            this._resolve(collision);
            return false;
        }

        position.x += dirX * sweepHit.travel;
        position.y += dirY * sweepHit.travel;
        position.z += dirZ * sweepHit.travel;
        this._resolve(collision);

        remaining.x -= dirX * sweepHit.travel;
        remaining.y -= dirY * sweepHit.travel;
        remaining.z -= dirZ * sweepHit.travel;

        // clip the rest of the move against the surface: drop the part that runs into it
        const dot = remaining.x * sweepHit.nx + remaining.y * sweepHit.ny + remaining.z * sweepHit.nz;
        if (dot < 0) {
            remaining.x -= dot * sweepHit.nx;
            remaining.y -= dot * sweepHit.ny;
            remaining.z -= dot * sweepHit.nz;
        }
        return true;
    }

    /**
     * How far the sphere can travel along a direction before it meets a surface, from nine rays:
     * one from the centre, reaching a radius further, and eight from the rim of the sphere's
     * silhouette. Writes the shortest travel and that surface's normal to `sweepHit`.
     *
     * @param {VoxelCollision} collision - The collision.
     * @param {number} dirX - Unit direction X.
     * @param {number} dirY - Unit direction Y.
     * @param {number} dirZ - Unit direction Z.
     * @param {number} distance - Length of the move.
     * @returns {boolean} True if a surface is in the way.
     * @private
     */
    _querySweep(collision, dirX, dirY, dirZ, distance) {
        const position = this._position;
        const radius = this.radius;

        // two unit vectors across the direction of travel: dir x up (or dir x right when the
        // travel is nearly vertical), then dir x that
        let tx;
        let ty;
        let tz;
        if (Math.abs(dirY) < 0.99) {
            tx = -dirZ;
            ty = 0;
            tz = dirX;
        } else {
            tx = 0;
            ty = dirZ;
            tz = -dirY;
        }
        const tLength = Math.hypot(tx, ty, tz);
        tx /= tLength;
        ty /= tLength;
        tz /= tLength;
        const bx = dirY * tz - dirZ * ty;
        const by = dirZ * tx - dirX * tz;
        const bz = dirX * ty - dirY * tx;

        let found = false;
        let bestTravel = Infinity;

        for (let i = 0; i < SWEEP_RAY_OFFSETS.length; i++) {
            const offset = SWEEP_RAY_OFFSETS[i];
            const centreRay = offset[2];
            const a = centreRay ? 0 : /** @type {number} */ (offset[0]) * radius;
            const b = centreRay ? 0 : /** @type {number} */ (offset[1]) * radius;
            const ox = position.x + tx * a + bx * b;
            const oy = position.y + ty * a + by * b;
            const oz = position.z + tz * a + bz * b;

            const hit = collision.queryRay(ox, oy, oz, dirX, dirY, dirZ, distance + (centreRay ? radius : 0) + COLLISION_SKIN);
            if (!hit) continue;

            const hitDistance = Math.max(0, (hit.x - ox) * dirX + (hit.y - oy) * dirY + (hit.z - oz) * dirZ);
            const travel = Math.min(distance, Math.max(0, hitDistance - (centreRay ? radius : 0) - COLLISION_SKIN));
            if (travel >= bestTravel) continue;

            const normal = collision.querySurfaceNormal(hit.x, hit.y, hit.z, dirX, dirY, dirZ);
            found = true;
            bestTravel = travel;
            sweepHit.nx = normal.nx;
            sweepHit.ny = normal.ny;
            sweepHit.nz = normal.nz;
            sweepHit.travel = travel;
        }

        return found;
    }

    /**
     * Push the sphere out of anything it overlaps. If that does not free it, go back to where it
     * last fitted.
     *
     * @param {VoxelCollision} collision - The collision.
     * @private
     */
    _resolve(collision) {
        const position = this._position;
        // `querySphere` is already corner-aware, so a single call is enough. The push is that of
        // a sphere a skin larger, which leaves the real one just clear of the surface. Upstream
        // pushes the sphere flush; a rim ray of the next sweep then starts on the surface the
        // sphere is sliding along, half the time inside it, reads as an obstacle dead ahead, and
        // the slide loses a third of its speed. The cheap test comes first: it has the same answer
        // as the query, and in free flight it is all that runs.
        if (sphereFits(collision, position.x, position.y, position.z, this.radius + COLLISION_SKIN) || !collision.querySphere(position.x, position.y, position.z, this.radius + COLLISION_SKIN, pushOut)) {
            // the larger sphere touches nothing, so the real one is clear: the usual case
            this._lastClear.x = position.x;
            this._lastClear.y = position.y;
            this._lastClear.z = position.z;
            this._hasLastClear = true;
            return;
        }
        position.x += pushOut.x;
        position.y += pushOut.y;
        position.z += pushOut.z;
        if (!this._isClear(collision, position) && this._hasLastClear) {
            position.x = this._lastClear.x;
            position.y = this._lastClear.y;
            position.z = this._lastClear.z;
        }
        if (this._isClear(collision, position)) {
            this._lastClear.x = position.x;
            this._lastClear.y = position.y;
            this._lastClear.z = position.z;
            this._hasLastClear = true;
        }
    }

    /**
     * @param {VoxelCollision} collision - The collision.
     * @param {Point} p - Sphere centre.
     * @returns {boolean} Whether the sphere fits there without touching geometry.
     * @private
     */
    _isClear(collision, p) {
        return sphereFits(collision, p.x, p.y, p.z, this.radius);
    }

    /**
     * @param {VoxelCollision} collision - The collision.
     * @private
     */
    _setLastClear(collision) {
        this._lastClear.x = this._position.x;
        this._lastClear.y = this._position.y;
        this._lastClear.z = this._position.z;
        this._hasLastClear = this._isClear(collision, this._position);
    }

    /**
     * Decide afresh, from the current position, whether collision is in force.
     *
     * @private
     */
    _engageOrHold() {
        const collision = this._collision;
        this._hasLastClear = false;
        if (!collision) {
            this._held = false;
            return;
        }
        this._held = !this._isClear(collision, this._position);
        if (!this._held) this._setLastClear(collision);
    }
}
