// Where a visitor can stand on voxel collision, and how to walk from one such
// place to another. SuperSplat Viewer has neither: its click-to-walk steers
// straight at the target, and its teleport accepts any surface. A tour needs
// both to respect the collision, so they are derived here from the voxels.
// Coordinates are the voxel file's frame: metres, Y up.
//
// The floor of a voxel column is the top of a solid voxel with an empty one
// above it. A visitor can stand on it when most of the footprint has ground
// under it and the walking capsule fits above it. The footprint is the five
// points the walker's own ground probe uses, the middle and four on the rim.
// The path search walks a lattice of such places, each worked out from the
// voxels when the search first reaches it and remembered for the rest of that
// search. Nothing is built ahead of time, so a scene costs nothing until
// someone asks for a path.

import { PENETRATION_EPSILON } from './collision.mjs';

/** @typedef {import('./collision.mjs').VoxelCollision} VoxelCollision */
/** @typedef {{x: number, y: number, z: number}} Point */

/**
 * The walking capsule, with the walker's option names so that `walker.options` can be passed.
 *
 * @typedef {object} Capsule
 * @property {number} [height] Height of the visitor from the floor to the capsule's top. Default 1.6.
 * @property {number} [radius] Capsule radius. Default 0.2.
 * @property {number} [hover] Gap between the floor and the capsule's bottom, which is also the
 * height of step the walker climbs. Default height / 8.
 */

/** Tolerance, in voxels, for a height that sits on a voxel boundary give or take rounding. */
const ON_BOUNDARY = 1e-6;

/** Scratch block mask for readBlock. */
const blockMask = new Uint32Array(2);

/** Scratch push-out for queryCapsule. */
const scratchPush = { x: 0, y: 0, z: 0 };

/**
 * @param {Capsule} [capsule] - Capsule as given.
 * @returns {{height: number, radius: number, hover: number}} Capsule with defaults, limited as the walker limits it.
 */
function capsuleOf(capsule = {}) {
    const height = numberOr(capsule.height, 1.6, false);
    const radius = Math.min(numberOr(capsule.radius, 0.2, false), height * 0.5);
    const hover = Math.min(numberOr(capsule.hover, height / 8, true), height - 2 * radius);
    return { height, radius, hover };
}

/**
 * @param {number | undefined} value - An option as given.
 * @param {number} fallback - Its default.
 * @param {boolean} zero - Whether zero is a valid value.
 * @returns {number} The option if it is a usable number, else the default.
 */
function numberOr(value, fallback, zero) {
    return typeof value === 'number' && (value > 0 || (zero && value === 0)) && value < Infinity ? value : fallback;
}

/**
 * @param {VoxelCollision} collision - The collision.
 * @param {number} k - Index of a solid voxel in a column.
 * @returns {number} Height of that voxel's top: the floor it makes.
 */
const topOf = (collision, k) => collision.gridMinY + (k + 1) * collision.voxelResolution;

/**
 * Height of the floor under a point: the first surface straight down from it.
 *
 * The search starts at `y`. A point inside geometry has no floor below it, so pass a height above
 * the surface that is wanted (a visitor's feet plus a little, not the feet themselves, which the
 * walker's spring may hold a hair under the surface).
 *
 * @param {VoxelCollision} collision - The scene's collision.
 * @param {number} x - Point X.
 * @param {number} y - Height to search down from.
 * @param {number} z - Point Z.
 * @param {number} maxDrop - How far below `y` the floor may be, in metres.
 * @returns {number | null} The floor's height, or null with none in reach.
 */
export function floorBelow(collision, x, y, z, maxDrop) {
    const res = collision.voxelResolution;
    const ix = Math.floor((x - collision.gridMinX) / res);
    const iz = Math.floor((z - collision.gridMinZ) / res);
    if (ix < 0 || iz < 0 || ix >= collision.numVoxelsX || iz >= collision.numVoxelsZ) return null;

    const start = Math.floor((y - collision.gridMinY) / res + ON_BOUNDARY);
    if (collision.isVoxelSolid(ix, start, iz)) return null;
    // the lowest voxel whose top is still within the drop
    const lowest = Math.max(0, Math.ceil((y - maxDrop - collision.gridMinY) / res - ON_BOUNDARY) - 1);
    for (let k = Math.min(start, collision.numVoxelsY) - 1; k >= lowest; k--) {
        if (collision.isVoxelSolid(ix, k, iz)) return topOf(collision, k);
    }
    return null;
}

/**
 * Whether the walking capsule fits with its feet at a point, touching no geometry and lying
 * wholly inside the grid. The same
 * answer as the walker's own test (`queryCapsule` finding nothing), reached by reading the voxels
 * a block at a time and stopping at the first one in the way, which is what makes the path search
 * affordable.
 *
 * @param {VoxelCollision} collision - The scene's collision.
 * @param {number} x - Feet X.
 * @param {number} y - Feet Y: the floor the visitor stands on.
 * @param {number} z - Feet Z.
 * @param {Capsule} [capsule] - The walking capsule.
 * @returns {boolean} True if the capsule is clear.
 */
export function capsuleFits(collision, x, y, z, capsule) {
    return shapeFits(collision, x, y, z, capsuleOf(capsule), false);
}

/**
 * The test behind capsuleFits, for the capsule or for the shape a place to stand has to clear.
 *
 * The capsule's lower end is round, so the capsule fits over a kerb taller than its hover height
 * that reaches under the curve. The walker can be there, but it cannot walk onto the kerb: ground
 * above the capsule's bottom is an obstacle to it. A place next to such a kerb therefore leads
 * nowhere the kerb is in the way of, and stairs steeper than the walker climbs are a run of such
 * places. With `flat` the lower end is cut off level at the hover height, a cylinder's end, which
 * makes anything under the capsule taller than a step count as in the way.
 *
 * @param {VoxelCollision} collision - The collision.
 * @param {number} x - Feet X.
 * @param {number} y - Feet Y.
 * @param {number} z - Feet Z.
 * @param {{height: number, radius: number, hover: number}} shape - Capsule, defaults filled in.
 * @param {boolean} flat - Whether the lower end is flat.
 * @returns {boolean} True if the shape is clear.
 */
function shapeFits(collision, x, y, z, { height, radius, hover }, flat) {
    const res = collision.voxelResolution;
    const minX = collision.gridMinX;
    const minY = collision.gridMinY;
    const minZ = collision.gridMinZ;
    // the capsule's inner segment, as the walker places it: from `hover` to `height` above the feet
    const centre = y + (hover + height) * 0.5;
    const half = Math.max(0, (height - hover) * 0.5 - radius);
    const segTop = centre + half;
    // with a flat end the segment runs down to the bottom itself, and what is below is ignored
    const bottom = y + hover;
    const segBottom = flat ? bottom : centre - half;
    const radiusSq = radius * radius;

    // Outside the grid is solid to a shape (VoxelCollision.blocksShape), so the shape has to lie
    // inside the grid, give or take the depth queryCapsule does not report.
    const low = flat ? bottom : segBottom - radius;
    if (
        x - radius < minX - PENETRATION_EPSILON ||
        z - radius < minZ - PENETRATION_EPSILON ||
        low < minY - PENETRATION_EPSILON ||
        x + radius > minX + collision.numVoxelsX * res + PENETRATION_EPSILON ||
        z + radius > minZ + collision.numVoxelsZ * res + PENETRATION_EPSILON ||
        segTop + radius > minY + collision.numVoxelsY * res + PENETRATION_EPSILON
    ) {
        return false;
    }

    // the voxels the capsule's bounds touch; the clamps only trim a bound that lies on a face
    const x0 = Math.max(0, Math.floor((x - radius - minX) / res));
    const y0 = Math.max(0, Math.floor((low - minY) / res));
    const z0 = Math.max(0, Math.floor((z - radius - minZ) / res));
    const x1 = Math.min(collision.numVoxelsX - 1, Math.floor((x + radius - minX) / res));
    const y1 = Math.min(collision.numVoxelsY - 1, Math.floor((segTop + radius - minY) / res));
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

                    // distance from the voxel's box to the nearest point of the segment, as
                    // VoxelCollision.resolveDeepestPenetrationCapsule measures it
                    const vMinX = minX + ix * res;
                    const vMinY = minY + iy * res;
                    const vMinZ = minZ + iz * res;
                    const vMaxX = vMinX + res;
                    const vMaxY = vMinY + res;
                    const vMaxZ = vMinZ + res;
                    // under a flat end; the allowance is for a step of exactly the hover height
                    if (flat && vMaxY <= bottom + res * ON_BOUNDARY) continue;
                    let segY;
                    if (segTop < vMinY) segY = segTop;
                    else if (segBottom > vMaxY) segY = segBottom;
                    else segY = Math.max(segBottom, Math.min(segTop, (vMinY + vMaxY) * 0.5));
                    const dx = x - Math.max(vMinX, Math.min(x, vMaxX));
                    const dy = segY - Math.max(vMinY, Math.min(segY, vMaxY));
                    const dz = z - Math.max(vMinZ, Math.min(z, vMaxZ));
                    const distSq = dx * dx + dy * dy + dz * dz;
                    if (distSq >= radiusSq) continue;
                    if (distSq <= 1e-12 || radius - Math.sqrt(distSq) > PENETRATION_EPSILON) return false;
                }
            }
        }
    }
    return true;
}

/**
 * Whether a visitor can stand at a point on a floor at the height of voxel `k`'s top.
 *
 * Standing needs ground, within a step of that height, under at least four of the footprint's
 * five points. Four, so that the edge of a platform is still a place to stand (one rim point
 * hangs over); not three, so that the top of a wall narrower than the capsule, where the walker
 * would balance on a line, and the corner of a platform are not. Then the capsule has to fit,
 * with nothing taller than a step under it (see shapeFits).
 *
 * @param {VoxelCollision} collision - The collision.
 * @param {number} x - Point X.
 * @param {number} z - Point Z.
 * @param {number} k - Index of the solid voxel whose top is the floor.
 * @param {{height: number, radius: number, hover: number}} capsule - Capsule, defaults filled in.
 * @returns {boolean} True if the place is standable.
 */
function standsOn(collision, x, z, k, capsule) {
    const res = collision.voxelResolution;
    const reach = Math.floor(capsule.hover / res + ON_BOUNDARY);
    let supported = 0;
    for (let i = 0; i < 5; i++) {
        const px = x + (i === 0 ? capsule.radius : i === 1 ? -capsule.radius : 0);
        const pz = z + (i === 2 ? capsule.radius : i === 3 ? -capsule.radius : 0);
        const ix = Math.floor((px - collision.gridMinX) / res);
        const iz = Math.floor((pz - collision.gridMinZ) / res);
        for (let j = k + reach; j >= k - reach; j--) {
            if (collision.isVoxelSolid(ix, j, iz)) {
                supported++;
                break;
            }
        }
    }
    return supported >= 4 && shapeFits(collision, x, topOf(collision, k), z, capsule, true);
}

/**
 * The floors of a point's column within a window around a height, nearest below first and then
 * nearest above, each as the index of its solid voxel. Below comes first so that a visitor put
 * down between two storeys lands on the lower one, not on its ceiling.
 *
 * @param {VoxelCollision} collision - The collision.
 * @param {number} x - Point X.
 * @param {number} y - Height the window is around.
 * @param {number} z - Point Z.
 * @param {number} maxDrop - How far below `y` a floor may be.
 * @param {number} maxRise - How far above `y` a floor may be.
 * @returns {number[]} Voxel indices of the floors, in order of preference.
 */
function floorsNear(collision, x, y, z, maxDrop, maxRise) {
    const res = collision.voxelResolution;
    const ix = Math.floor((x - collision.gridMinX) / res);
    const iz = Math.floor((z - collision.gridMinZ) / res);
    /** @type {number[]} */
    const floors = [];
    if (ix < 0 || iz < 0 || ix >= collision.numVoxelsX || iz >= collision.numVoxelsZ) return floors;
    const at = (y - collision.gridMinY) / res;
    // voxel k is a floor at or below y when its top, (k + 1) voxels up, is not above y
    const firstBelow = Math.min(collision.numVoxelsY - 1, Math.floor(at + ON_BOUNDARY) - 1);
    const lowest = Math.max(0, Math.ceil(at - maxDrop / res - ON_BOUNDARY) - 1);
    const highest = Math.min(collision.numVoxelsY - 1, Math.floor(at + maxRise / res + ON_BOUNDARY) - 1);
    const isFloor = (/** @type {number} */ k) => collision.isVoxelSolid(ix, k, iz) && !collision.isVoxelSolid(ix, k + 1, iz);
    for (let k = firstBelow; k >= lowest; k--) if (isFloor(k)) floors.push(k);
    for (let k = Math.max(0, firstBelow + 1); k <= highest; k++) if (isFloor(k)) floors.push(k);
    return floors;
}

/**
 * Whether a visitor can stand at a point, and where exactly: the point moved straight down or up
 * onto the floor. The whole capsule has to be inside the grid, so nobody stands on a surface
 * with less than the visitor's height of grid above it, or nearer a grid face than the radius.
 *
 * @param {VoxelCollision} collision - The scene's collision.
 * @param {number} x - Point X.
 * @param {number} y - Rough height of the feet.
 * @param {number} z - Point Z.
 * @param {Capsule} [capsule] - The walking capsule.
 * @param {object} [options] - How far from `y` the floor may be.
 * @param {number} [options.maxDrop] - How far below. Default the capsule's hover (a step).
 * Infinity lands a point from any height, as when entering walking from a view high above.
 * @param {number} [options.maxRise] - How far above, for a point sunk into the ground. Default
 * the capsule's hover.
 * @returns {Point | null} The feet position on the floor, or null if there is nowhere to stand.
 */
export function standable(collision, x, y, z, capsule, options = {}) {
    const shape = capsuleOf(capsule);
    const maxDrop = options.maxDrop ?? shape.hover;
    const maxRise = options.maxRise ?? shape.hover;
    for (const k of floorsNear(collision, x, y, z, maxDrop, maxRise)) {
        if (standsOn(collision, x, z, k, shape)) return { x, y: topOf(collision, k), z };
    }
    return null;
}

/**
 * Where a pointing ray would put a visitor, for VR teleport and for showing a target under a
 * pointer.
 *
 * The ray stops at the first surface. If that is ground a visitor can stand on, that is the
 * target; ground too close to a wall for the capsule gives the nearest place clear of the wall.
 * If the surface is a wall, the target is the floor at the wall's foot, when the ray hit the
 * wall no higher than the visitor is tall; pointing at the base of a wall is how people aim at
 * the floor beside it. Anything else (a ceiling, a ledge too narrow to stand on, open air) is
 * reported with `valid` false, so that the caller can still draw where the ray ends.
 *
 * Whether the visitor could walk to the target is not checked: a teleport may cross a gap or
 * reach another level. Ask `findPath` where that matters.
 *
 * @param {VoxelCollision} collision - The scene's collision.
 * @param {Point} origin - Start of the ray.
 * @param {Point} direction - Direction of the ray; any length.
 * @param {number} maxDistance - Reach of the ray in metres.
 * @param {Capsule} [capsule] - The walking capsule.
 * @returns {{x: number, y: number, z: number, valid: boolean, normal: Point}} The feet position
 * to teleport to when `valid`, else the point where the ray ended; and the normal of the surface
 * there, facing the ray (straight up where the ray hit nothing).
 */
export function teleportTarget(collision, origin, direction, maxDistance, capsule) {
    const shape = capsuleOf(capsule);
    const length = Math.hypot(direction.x, direction.y, direction.z);
    if (!(length > 0) || !(maxDistance > 0)) {
        return { x: origin.x, y: origin.y, z: origin.z, valid: false, normal: { x: 0, y: 1, z: 0 } };
    }
    const dx = direction.x / length;
    const dy = direction.y / length;
    const dz = direction.z / length;

    const hit = collision.queryRay(origin.x, origin.y, origin.z, dx, dy, dz, maxDistance);
    if (!hit) {
        return {
            x: origin.x + dx * maxDistance,
            y: origin.y + dy * maxDistance,
            z: origin.z + dz * maxDistance,
            valid: false,
            normal: { x: 0, y: 1, z: 0 }
        };
    }
    const surface = collision.querySurfaceNormal(hit.x, hit.y, hit.z, dx, dy, dz);
    const normal = { x: surface.nx, y: surface.ny, z: surface.nz };
    const res = collision.voxelResolution;

    // Ground: level, or a slope of up to 45 degrees, about as steep as the walker climbs.
    // The normal is one of nine directions, so its Y is 1, about 0.7, 0 or negative. It is
    // judged from a patch of voxels around the hit, and on a ledge narrower than the patch the
    // sides outvote the top; a ray that came down onto the top of a voxel hit ground all the same.
    const row = (hit.y - collision.gridMinY) / res;
    const ix = Math.floor((hit.x + dx * res * 1e-3 - collision.gridMinX) / res);
    const iz = Math.floor((hit.z + dz * res * 1e-3 - collision.gridMinZ) / res);
    const onTop = dy < 0 && Math.abs(row - Math.round(row)) < 1e-6 && collision.isVoxelSolid(ix, Math.round(row) - 1, iz) && !collision.isVoxelSolid(ix, Math.round(row), iz);
    if (normal.y > 0.5 || onTop) {
        const up = normal.y > 0.5 ? normal : { x: 0, y: 1, z: 0 };
        let place = standable(collision, hit.x, hit.y, hit.z, shape);
        if (!place) {
            // Too close to a wall to stand: move the target clear of it, as far as the capsule
            // is pushed, so that the floor along a wall is not a dead band a radius wide.
            const floor = floorBelow(collision, hit.x, hit.y + shape.hover, hit.z, 2 * shape.hover);
            const half = Math.max(0, (shape.height - shape.hover) * 0.5 - shape.radius);
            if (floor !== null && collision.queryCapsule(hit.x, floor + (shape.hover + shape.height) * 0.5, hit.z, half, shape.radius, scratchPush)) {
                const away = Math.hypot(scratchPush.x, scratchPush.z);
                if (away > 0 && away <= shape.radius) {
                    // a millimetre more than the push, which leaves the capsule exactly touching
                    const scale = (away + 1e-3) / away;
                    place = standable(collision, hit.x + scratchPush.x * scale, floor, hit.z + scratchPush.z * scale, shape);
                }
            }
        }
        if (place) return { ...place, valid: true, normal: up };
        return { x: hit.x, y: hit.y, z: hit.z, valid: false, normal: up };
    }

    // A wall: try the floor at its foot, a capsule's radius and a voxel out from the face.
    const out = Math.hypot(normal.x, normal.z);
    if (normal.y >= 0 && out > 0) {
        const reach = (shape.radius + res) / out;
        const fx = hit.x + normal.x * reach;
        const fz = hit.z + normal.z * reach;
        const place = standable(collision, fx, hit.y, fz, shape, { maxDrop: shape.height, maxRise: 0 });
        if (place) {
            const floor = collision.querySurfaceNormal(place.x, place.y, place.z, 0, -1, 0);
            return { ...place, valid: true, normal: { x: floor.nx, y: floor.ny, z: floor.nz } };
        }
    }
    return { x: hit.x, y: hit.y, z: hit.z, valid: false, normal };
}

// ============================================================================
// Path search
// ============================================================================

/**
 * @param {VoxelCollision} collision - The collision.
 * @param {number} ix - Voxel column X.
 * @param {number} iz - Voxel column Z.
 * @param {number} top - Row to start under; the caller has checked that it is empty.
 * @param {number} bottom - Lowest row to consider.
 * @returns {number} Row of the first solid voxel below `top`, or -1 with none down to `bottom`.
 */
function surfaceBelow(collision, ix, iz, top, bottom) {
    for (let k = top - 1; k >= bottom && k >= 0; k--) {
        if (collision.isVoxelSolid(ix, k, iz)) return k;
    }
    return -1;
}

/** Added to a remembered floor that bridges a gap. Above any row index (at most 2^19). */
const BRIDGED = 2 ** 20;

/** Moves to the eight neighbours of a lattice cell: the four straight ones first. */
const NEIGHBOURS = [
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1],
    [1, 1],
    [1, -1],
    [-1, 1],
    [-1, -1]
];

/**
 * The lattice a path search runs on, and what it has learnt about it so far.
 *
 * A cell is a square of `k` by `k` voxel columns, stood for by the centre of one of them. A node
 * of the search is a cell together with a floor in it, so that two storeys over the same spot
 * are different nodes.
 */
class Lattice {
    /**
     * @param {VoxelCollision} collision - The collision.
     * @param {{height: number, radius: number, hover: number}} capsule - Capsule, defaults filled in.
     * @param {number} k - Voxels along a cell's side.
     * @param {number} stepVoxels - Largest difference between neighbouring floors, in voxels.
     */
    constructor(collision, capsule, k, stepVoxels) {
        this.collision = collision;
        this.capsule = capsule;
        this.k = k;
        this.stepVoxels = stepVoxels;
        this.res = collision.voxelResolution;
        /** Which of a cell's columns stands for it: the middle one. */
        this.offset = (k - 1) >> 1;
        this.ni = Math.ceil(collision.numVoxelsX / k);
        this.nj = Math.ceil(collision.numVoxelsZ / k);
        this.ny = collision.numVoxelsY;
        if (!Number.isSafeInteger(this.ni * this.nj * (this.ny + 1))) {
            throw new Error('The voxel grid is too large for a path search.');
        }
        /**
         * @type {Map<number, number>} Floor reached in a cell from a neighbouring floor, or -1;
         * plus BRIDGED where the floor is the rim's, over a gap.
         */
        this.floors = new Map();
        /** @type {Map<number, boolean>} Whether a cell's floor is standable. */
        this.stands = new Map();
        /** @type {Map<number, boolean>} Whether the capsule fits over a cell that bridges a gap. */
        this.fits = new Map();
        /** How many places have been worked out from the voxels, for the caller's budget. */
        this.evaluations = 0;
    }

    /**
     * @param {number} ci - Cell index along X.
     * @param {number} cj - Cell index along Z.
     * @param {number} fy - Floor voxel index.
     * @returns {number} One number that names the node.
     */
    key(ci, cj, fy) {
        return (ci * this.nj + cj) * (this.ny + 1) + fy;
    }

    /** @param {number} ci - Cell index along X. @returns {number} World X of the cell's point. */
    x(ci) {
        return this.collision.gridMinX + (ci * this.k + this.offset + 0.5) * this.res;
    }

    /** @param {number} cj - Cell index along Z. @returns {number} World Z of the cell's point. */
    z(cj) {
        return this.collision.gridMinZ + (cj * this.k + this.offset + 0.5) * this.res;
    }

    /**
     * World X in cell units, measured so that cell `i` runs from i to i + 1 with its point in
     * the middle. (The point is the centre of a voxel column, which for an even `k` is not the
     * middle of the cell's `k` columns, so the cells are taken around the points instead.)
     *
     * @param {number} x - World X.
     * @returns {number} Position along the lattice's first axis.
     */
    u(x) {
        return ((x - this.collision.gridMinX) / this.res - this.offset - 0.5) / this.k + 0.5;
    }

    /** @param {number} z - World Z. @returns {number} Position along the lattice's second axis. */
    v(z) {
        return ((z - this.collision.gridMinZ) / this.res - this.offset - 0.5) / this.k + 0.5;
    }

    /** @param {number} x - World X. @returns {number} Index of the cell whose point is nearest. */
    ci(x) {
        return Math.floor(this.u(x));
    }

    /** @param {number} z - World Z. @returns {number} Index of the cell whose point is nearest. */
    cj(z) {
        return Math.floor(this.v(z));
    }

    /**
     * @param {number} ci - Cell index along X.
     * @param {number} cj - Cell index along Z.
     * @param {number} fy - Floor voxel index.
     * @returns {boolean} Whether a visitor can stand on that floor of the cell.
     */
    stand(ci, cj, fy) {
        const key = this.key(ci, cj, fy);
        let result = this.stands.get(key);
        if (result === undefined) {
            this.evaluations++;
            result = standsOn(this.collision, this.x(ci), this.z(cj), fy, this.capsule);
            this.stands.set(key, result);
        }
        return result;
    }

    /**
     * The floor a visitor reaches by stepping into a cell from a neighbouring floor: the first
     * surface down from a step above that floor, if it is no more than a step below it and can be
     * stood on.
     *
     * Where the cell's own column has no surface in that range (a crack, a hole in a scanned
     * floor) the surface under the capsule's rim stands in, if two opposite rim points have one:
     * the walker's spring is held up by whichever of its probe rays find ground, and there it
     * has ground on both sides. Every place across a gap needs such a pair, which a gap up to
     * the capsule's radius wide gives; a wider one is the end of the floor.
     *
     * @param {number} ci - Cell index along X.
     * @param {number} cj - Cell index along Z.
     * @param {number} from - Floor voxel index the visitor steps from.
     * @returns {number} Floor voxel index in the cell, or -1 if the step cannot be made.
     */
    step(ci, cj, from) {
        if (ci < 0 || cj < 0 || ci >= this.ni || cj >= this.nj) return -1;
        const key = this.key(ci, cj, from);
        let floor = this.floors.get(key);
        if (floor === undefined) {
            floor = -1;
            const collision = this.collision;
            const ix = ci * this.k + this.offset;
            const iz = cj * this.k + this.offset;
            const top = from + this.stepVoxels + 1;
            const bottom = from - this.stepVoxels;
            // solid a step above the floor being left is a wall, or a ledge too high to climb
            if (!collision.isVoxelSolid(ix, top, iz)) {
                floor = surfaceBelow(collision, ix, iz, top, bottom);
                if (floor < 0) {
                    // nothing under the middle: the higher surface of an opposite pair on the rim
                    const r = this.capsule.radius;
                    const x = this.x(ci);
                    const z = this.z(cj);
                    const under = (/** @type {number} */ dx, /** @type {number} */ dz) => {
                        const rx = Math.floor((x + dx - collision.gridMinX) / this.res);
                        const rz = Math.floor((z + dz - collision.gridMinZ) / this.res);
                        return collision.isVoxelSolid(rx, top, rz) ? -1 : surfaceBelow(collision, rx, rz, top, bottom);
                    };
                    for (let axis = 0; axis < 2 && floor < 0; axis++) {
                        const a = axis === 0 ? under(r, 0) : under(0, r);
                        const b = a < 0 ? -1 : axis === 0 ? under(-r, 0) : under(0, -r);
                        if (b >= 0) floor = Math.max(a, b) + BRIDGED;
                    }
                }
            }
            this.floors.set(key, floor);
        }
        if (floor < 0) return -1;
        if (floor < BRIDGED) return this.stand(ci, cj, floor) ? floor : -1;
        // over a gap the footprint rule has been answered above; the capsule still has to fit
        floor -= BRIDGED;
        const fitKey = this.key(ci, cj, floor);
        let fits = this.fits.get(fitKey);
        if (fits === undefined) {
            this.evaluations++;
            fits = shapeFits(this.collision, this.x(ci), topOf(this.collision, floor), this.z(cj), this.capsule, true);
            this.fits.set(fitKey, fits);
        }
        return fits ? floor : -1;
    }

    /**
     * The standable cell nearest to a point, for the two ends of a path: the visitor may be
     * pressed against a wall where the cell under them has no room, and a click may land on a
     * wall or a table.
     *
     * @param {Point} p - The point.
     * @param {number} radius - How far from the point, horizontally, a cell may be.
     * @param {number} maxDrop - How far below the point its floor may be.
     * @param {number} maxRise - How far above.
     * @returns {{ci: number, cj: number, fy: number} | null} The node, or null with none in reach.
     */
    nearest(p, radius, maxDrop, maxRise) {
        const size = this.res * this.k;
        const span = Math.ceil(radius / size) + 1;
        const ci0 = this.ci(p.x);
        const cj0 = this.cj(p.z);
        /** @type {{ci: number, cj: number, distance: number}[]} */
        const cells = [];
        for (let dj = -span; dj <= span; dj++) {
            for (let di = -span; di <= span; di++) {
                const ci = ci0 + di;
                const cj = cj0 + dj;
                if (ci < 0 || cj < 0 || ci >= this.ni || cj >= this.nj) continue;
                const distance = Math.hypot(this.x(ci) - p.x, this.z(cj) - p.z);
                // the cell under the point is always tried, however coarse the lattice
                if (distance <= radius || (di === 0 && dj === 0)) cells.push({ ci, cj, distance });
            }
        }
        cells.sort((a, b) => a.distance - b.distance);
        for (const { ci, cj } of cells) {
            for (const fy of floorsNear(this.collision, this.x(ci), p.y, this.z(cj), maxDrop, maxRise)) {
                if (this.stand(ci, cj, fy)) return { ci, cj, fy };
            }
        }
        return null;
    }

    /**
     * Whether a visitor can walk the straight line between two places: every cell the line
     * crosses is standable and no more than a step from the one before. Where the line passes
     * exactly through a corner between cells, both cells beside the corner must be walkable too,
     * so that the line does not squeeze between two obstacles that touch at their corners.
     *
     * @param {{x: number, z: number, ci: number, cj: number, fy: number}} a - Where the line starts.
     * @param {{x: number, z: number, ci: number, cj: number, fy: number}} b - Where it ends.
     * @returns {boolean} True if the line can be walked.
     */
    walkable(a, b) {
        // positions in cell units
        const u0 = this.u(a.x);
        const v0 = this.v(a.z);
        const du = this.u(b.x) - u0;
        const dv = this.v(b.z) - v0;
        const stepI = du > 0 ? 1 : -1;
        const stepJ = dv > 0 ? 1 : -1;
        // how far along the line (0 to 1) the next cell boundary on each axis is
        const tDeltaI = du !== 0 ? Math.abs(1 / du) : Infinity;
        const tDeltaJ = dv !== 0 ? Math.abs(1 / dv) : Infinity;
        let tMaxI = du !== 0 ? ((du > 0 ? a.ci + 1 : a.ci) - u0) / du : Infinity;
        let tMaxJ = dv !== 0 ? ((dv > 0 ? a.cj + 1 : a.cj) - v0) / dv : Infinity;

        let ci = a.ci;
        let cj = a.cj;
        let fy = a.fy;
        // every step moves one cell closer to b's on one axis or both
        while (ci !== b.ci || cj !== b.cj) {
            if (Math.abs(tMaxI - tMaxJ) < 1e-9 && ci !== b.ci && cj !== b.cj) {
                // through a corner: a diagonal step, allowed only past two walkable sides
                if (this.step(ci + stepI, cj, fy) < 0 || this.step(ci, cj + stepJ, fy) < 0) return false;
                ci += stepI;
                cj += stepJ;
                tMaxI += tDeltaI;
                tMaxJ += tDeltaJ;
            } else if ((tMaxI < tMaxJ && ci !== b.ci) || cj === b.cj) {
                ci += stepI;
                tMaxI += tDeltaI;
            } else {
                cj += stepJ;
                tMaxJ += tDeltaJ;
            }
            fy = this.step(ci, cj, fy);
            if (fy < 0) return false;
        }
        // the same spot on another storey is not the place meant
        return fy === b.fy;
    }
}

/**
 * A binary min-heap of search nodes by priority.
 */
class Heap {
    constructor() {
        /** @type {number[]} */
        this.keys = [];
        /** @type {number[]} */
        this.priorities = [];
    }

    /** @returns {number} Number of entries. */
    get size() {
        return this.keys.length;
    }

    /**
     * @param {number} key - Node.
     * @param {number} priority - Lower leaves first.
     */
    push(key, priority) {
        const { keys, priorities } = this;
        let i = keys.length;
        keys.push(key);
        priorities.push(priority);
        while (i > 0) {
            const parent = (i - 1) >> 1;
            if (priorities[parent] <= priority) break;
            keys[i] = keys[parent];
            priorities[i] = priorities[parent];
            i = parent;
        }
        keys[i] = key;
        priorities[i] = priority;
    }

    /** @returns {number} The node with the lowest priority, removed. */
    pop() {
        const { keys, priorities } = this;
        const top = keys[0];
        const key = /** @type {number} */ (keys.pop());
        const priority = /** @type {number} */ (priorities.pop());
        const n = keys.length;
        if (n > 0) {
            let i = 0;
            for (;;) {
                let child = 2 * i + 1;
                if (child >= n) break;
                if (child + 1 < n && priorities[child + 1] < priorities[child]) child++;
                if (priorities[child] >= priority) break;
                keys[i] = keys[child];
                priorities[i] = priorities[child];
                i = child;
            }
            keys[i] = key;
            priorities[i] = priority;
        }
        return top;
    }
}

/**
 * @typedef {object} PathOptions
 * @property {Capsule} [capsule] The walking capsule. Default the walker's default.
 * @property {number} [stepHeight] Largest height difference between neighbouring places, up or
 * down, in metres. Default the capsule's hover, which is what the walker climbs without help.
 * A drop deeper than this is a gap, and the path crosses one only where it is no wider than the
 * capsule's radius.
 * @property {number} [cell] Spacing of the places the search considers, in metres; rounded to a
 * whole number of voxels. Default half the capsule's radius. A passage is found only if a row of
 * places fits through it, so a passage barely wider than the capsule needs a spacing of one voxel,
 * at four times the work.
 * @property {number} [maxNodes] Most places the search may expand before it gives up. Default
 * 20000. This bounds the time a click at an unreachable spot can take.
 * @property {number} [snap] How far, horizontally, an end of the path may be moved to reach a
 * place where a visitor can stand. Default 2.5 capsule radii.
 * @property {number} [weight] How strongly the search prefers places nearer the destination, 1
 * or more. At 1 (the default) the path found is a shortest one. Above 1 the search heads for
 * the destination and widens only where something is in the way, which reaches a far place
 * with a fraction of the work; the path may then be longer than the shortest by up to this
 * factor, before the straightening that follows takes most of that back.
 */

/**
 * A walkable path between two points, or null if the search finds none.
 *
 * The path runs over places a visitor can stand, each no more than a step above or below the
 * last, never cutting the corner of an obstacle. It comes back as few straight legs as the
 * collision allows, not as the grid moves the search made. Following it with the walker is the
 * caller's part: aim at the next point and let the walker's own collision keep it honest.
 *
 * `to` may be rough: a click on a wall or a table finds the floor beside it, within `snap`
 * horizontally and the visitor's height vertically.
 *
 * @param {VoxelCollision} collision - The scene's collision.
 * @param {Point} from - Where the visitor's feet are.
 * @param {Point} to - Where they should go.
 * @param {PathOptions} [options] - Capsule and limits.
 * @returns {Point[] | null} Feet positions from `from` (on its floor) to the destination, or
 * null: no route, an end with nowhere to stand, or the budget spent.
 */
export function findPath(collision, from, to, options = {}) {
    const capsule = capsuleOf(options.capsule);
    const res = collision.voxelResolution;
    const stepHeight = numberOr(options.stepHeight, capsule.hover, true);
    const stepVoxels = Math.floor(stepHeight / res + ON_BOUNDARY);
    const k = Math.max(1, Math.round(numberOr(options.cell, capsule.radius * 0.5, false) / res));
    const maxNodes = options.maxNodes === Infinity ? Infinity : numberOr(options.maxNodes, 20000, true);
    const snap = numberOr(options.snap, capsule.radius * 2.5, true);
    const weight = Math.max(1, numberOr(options.weight, 1, false));
    const lattice = new Lattice(collision, capsule, k, stepVoxels);
    const size = res * k;

    // The ends may be above their floor (a click on a wall, feet in mid-jump) by up to the
    // visitor's height, or a step below it.
    const start = lattice.nearest(from, snap, capsule.height, stepHeight);
    const goal = start && lattice.nearest(to, snap, capsule.height, stepHeight);
    if (!start || !goal) return null;

    const startKey = lattice.key(start.ci, start.cj, start.fy);
    const goalKey = lattice.key(goal.ci, goal.cj, goal.fy);
    // Octile distance: the length of the shortest run of straight and diagonal moves, which
    // never overestimates, so with a weight of 1 the first path to reach the goal is a shortest
    // one. A larger weight trades that for a search that goes straight at the goal.
    const estimate = (/** @type {number} */ ci, /** @type {number} */ cj) => {
        const di = Math.abs(ci - goal.ci);
        const dj = Math.abs(cj - goal.cj);
        return weight * size * (Math.max(di, dj) + (Math.SQRT2 - 1) * Math.min(di, dj));
    };

    /** @type {Map<number, {ci: number, cj: number, fy: number, cost: number, parent: number, done: boolean}>} */
    const nodes = new Map();
    nodes.set(startKey, { ...start, cost: 0, parent: -1, done: false });
    const open = new Heap();
    open.push(startKey, estimate(start.ci, start.cj));
    const reached = [-1, -1, -1, -1];
    let expanded = 0;
    let found = false;

    while (open.size) {
        const key = open.pop();
        const node = /** @type {NonNullable<ReturnType<typeof nodes.get>>} */ (nodes.get(key));
        if (node.done) continue; // an older, costlier entry for a node already expanded
        if (key === goalKey) {
            found = true;
            break;
        }
        if (expanded >= maxNodes) return null;
        expanded++;
        node.done = true;

        for (let n = 0; n < 8; n++) {
            const di = NEIGHBOURS[n][0];
            const dj = NEIGHBOURS[n][1];
            const diagonal = n >= 4;
            if (diagonal) {
                // no corner cutting: both straight neighbours beside the diagonal must be reachable
                const besideI = di > 0 ? 0 : 1;
                const besideJ = dj > 0 ? 2 : 3;
                if (reached[besideI] < 0 || reached[besideJ] < 0) continue;
            }
            const ci = node.ci + di;
            const cj = node.cj + dj;
            const fy = lattice.step(ci, cj, node.fy);
            if (!diagonal) reached[n] = fy;
            if (fy < 0) continue;

            const cost = node.cost + size * (diagonal ? Math.SQRT2 : 1);
            const nextKey = lattice.key(ci, cj, fy);
            const known = nodes.get(nextKey);
            if (known) {
                if (known.done || known.cost <= cost) continue;
                known.cost = cost;
                known.parent = key;
            } else {
                nodes.set(nextKey, { ci, cj, fy, cost, parent: key, done: false });
            }
            open.push(nextKey, cost + estimate(ci, cj));
        }
    }
    if (!found) return null;

    // --- The grid moves from the goal back to the start, then the other way round as places ---
    /** @type {{x: number, z: number, ci: number, cj: number, fy: number}[]} */
    const places = [];
    for (let key = goalKey; key !== -1; ) {
        const node = /** @type {NonNullable<ReturnType<typeof nodes.get>>} */ (nodes.get(key));
        places.push({ x: lattice.x(node.ci), z: lattice.z(node.cj), ci: node.ci, cj: node.cj, fy: node.fy });
        key = node.parent;
    }
    places.reverse();

    // The ends are where the visitor is and where they asked to go, not the middles of the
    // cells those fall in, wherever those exact points are themselves in the search's cells.
    places.unshift({ x: from.x, z: from.z, ci: lattice.ci(from.x), cj: lattice.cj(from.z), fy: start.fy });
    const exact = standable(collision, to.x, to.y, to.z, capsule, { maxDrop: capsule.height, maxRise: stepHeight });
    if (exact && lattice.ci(to.x) === goal.ci && lattice.cj(to.z) === goal.cj && Math.abs(exact.y - topOf(collision, goal.fy)) < res * 0.5) {
        places.push({ x: to.x, z: to.z, ci: goal.ci, cj: goal.cj, fy: goal.fy });
    }

    // --- String pulling: from each kept place, go straight to the furthest place that a
    // straight walk reaches. The furthest is looked for by doubling the stride and then halving
    // the gap, which finds a far place, not always the furthest, in a few tries per leg. ---
    const pulled = [places[0]];
    for (let i = 0; i < places.length - 1; ) {
        let good = i + 1; // the next place is a grid move away, or an end beside its cell
        let stride = 2;
        let bad = places.length;
        while (i + stride < places.length) {
            if (lattice.walkable(places[i], places[i + stride])) {
                good = i + stride;
                stride *= 2;
            } else {
                bad = i + stride;
                break;
            }
        }
        if (bad === places.length && good !== places.length - 1 && lattice.walkable(places[i], places[places.length - 1])) {
            good = places.length - 1;
        }
        while (bad - good > 1 && good !== places.length - 1) {
            const middle = (good + bad) >> 1;
            if (lattice.walkable(places[i], places[middle])) good = middle;
            else bad = middle;
        }
        pulled.push(places[good]);
        i = good;
    }

    return pulled.map(place => ({ x: place.x, y: topOf(collision, place.fy), z: place.z }));
}
