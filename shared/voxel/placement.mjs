// Where to put a visitor who enters walking, or who is sent to a place that
// is only roughly known: the nearest spot to stand, looking outward from the
// point asked for. And where a click sends a walking visitor: the route to
// the spot under the pointer. Coordinates are the voxel file's frame: metres,
// Y up.

import { standable, teleportTarget, findPath } from './floor.mjs';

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

/**
 * The two searches a click may cost. The first finds a shortest path and gives up early; it
 * settles a click within about 25 m in a furnished room. The second heads for the destination
 * and reaches further with the same work, on a path a little less direct. Together they bound
 * what a click on a spot with no route costs: about 8000 places, which is 50 ms on a desktop.
 */
const ROUTE_SEARCHES = [
    { maxNodes: 3000, weight: 1 },
    { maxNodes: 5000, weight: 3 }
];

/**
 * A walkable path between two points within the time a click may take: `findPath`, first for a
 * shortest path and then, if that search ran out, for any path found by heading for the goal.
 *
 * @param {VoxelCollision} collision - The scene's collision.
 * @param {Point} from - Where the visitor's feet are.
 * @param {Point} to - Where they should go; may be rough, as for findPath.
 * @param {Capsule} [capsule] - The walking capsule. Its hover is the step height of the path.
 * @returns {Point[] | null} Feet positions from `from` to the destination, or null with no route found.
 */
export function findRoute(collision, from, to, capsule) {
    for (const search of ROUTE_SEARCHES) {
        const path = findPath(collision, from, to, { capsule, ...search });
        if (path) return path;
    }
    return null;
}

/**
 * @typedef {object} ClickRoute
 * @property {Point | null} point Where the click landed: the place to stand that it means, or the
 * surface under the pointer where there is none; null if the pointer is on nothing.
 * @property {Point[] | null} path The route there from the visitor's feet, or null: nothing under
 * the pointer, nowhere to stand there, or no way to walk to it.
 */

/**
 * Where a click in the view sends a walking visitor.
 *
 * The ray from the pointer stops at the first surface. What it means is decided as for a
 * teleport (`teleportTarget`): ground is the spot itself, moved clear of a wall beside it, and
 * the base of a wall is the floor at its foot. A surface that is neither, such as a table top
 * too small to stand on, is handed to the path search as it is, which looks for floor beside it.
 * The route then has to exist: unlike a teleport, a click never crosses a gap or a wall.
 *
 * @param {VoxelCollision} collision - The scene's collision.
 * @param {Point} origin - Start of the pointer's ray: the camera.
 * @param {Point} direction - Its direction; any length.
 * @param {Point} feet - Where the visitor's feet are.
 * @param {Capsule} [capsule] - The walking capsule.
 * @param {number} [reach] - How far the ray reaches, in metres. Default 100.
 * @returns {ClickRoute} The spot and the route to it.
 */
export function clickRoute(collision, origin, direction, feet, capsule, reach = 100) {
    const length = Math.hypot(direction.x, direction.y, direction.z);
    if (!(length > 0)) return { point: null, path: null };
    const hit = collision.queryRay(origin.x, origin.y, origin.z, direction.x / length, direction.y / length, direction.z / length, reach);
    if (!hit) return { point: null, path: null };
    const place = teleportTarget(collision, origin, direction, reach, capsule);
    const point = place.valid ? { x: place.x, y: place.y, z: place.z } : { x: hit.x, y: hit.y, z: hit.z };
    return { point, path: findRoute(collision, feet, point, capsule) };
}
