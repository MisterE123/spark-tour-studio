// Where to put a visitor who enters walking, or who is sent to a place that
// is only roughly known: the nearest spot to stand, looking outward from the
// point asked for. Coordinates are the voxel file's frame: metres, Y up.

import { standable } from './floor.mjs';

/** @typedef {import('./collision.mjs').VoxelCollision} VoxelCollision */
/** @typedef {import('./floor.mjs').Capsule} Capsule */
/** @typedef {{x: number, y: number, z: number}} Point */

/** Directions tried on each ring around the point. */
const RING_DIRECTIONS = 16;

/**
 * @typedef {object} PlacementOptions
 * @property {number} [radius] How far from the point, horizontally, the place may be. Default 3.
 * @property {number} [spacing] Distance between the rings searched. Default 0.25, and never less
 * than a voxel.
 * @property {number} [maxDrop] How far below the point the floor may be. Default 5: the point is
 * usually an eye or a camera, well above the floor it looks at.
 * @property {number} [maxRise] How far above the point the floor may be, for a point that sits on
 * the floor or a little under it. Default 0.35.
 * @property {(feet: Point) => boolean} [accept] A further condition on the place, such as room
 * for a tracked head.
 */

/**
 * The place to stand nearest to a point: straight below it (or just above), or else the first
 * found on rings of growing radius around it. The floor nearest below the point is preferred at
 * each spot, so a point between two storeys lands on the lower one, and a floor too small to
 * stand on (a table, a ledge) gives way to the one under it.
 *
 * @param {VoxelCollision} collision - The scene's collision.
 * @param {Point} point - Where the visitor should be, roughly: an eye position or a marker.
 * @param {Capsule} [capsule] - The walking capsule.
 * @param {PlacementOptions} [options] - Reach of the search.
 * @returns {Point | null} Feet position on the floor, or null with nowhere to stand in reach.
 */
export function nearestStandable(collision, point, capsule, options = {}) {
    const radius = options.radius ?? 3;
    const spacing = Math.max(options.spacing ?? 0.25, collision.voxelResolution);
    const range = { maxDrop: options.maxDrop ?? 5, maxRise: options.maxRise ?? 0.35 };
    const accept = options.accept;
    /** @type {(x: number, z: number) => Point | null} */
    const at = (x, z) => {
        const feet = standable(collision, x, point.y, z, capsule, range);
        return feet && (!accept || accept(feet)) ? feet : null;
    };

    const here = at(point.x, point.z);
    if (here) return here;
    for (let distance = spacing; distance <= radius + 1e-9; distance += spacing) {
        // alternate rings are turned by half a step, so that the directions between are tried too
        const turn = Math.round(distance / spacing) % 2 ? 0 : Math.PI / RING_DIRECTIONS;
        for (let i = 0; i < RING_DIRECTIONS; i++) {
            const angle = turn + (i * 2 * Math.PI) / RING_DIRECTIONS;
            const feet = at(point.x + Math.cos(angle) * distance, point.z + Math.sin(angle) * distance);
            if (feet) return feet;
        }
    }
    return null;
}
