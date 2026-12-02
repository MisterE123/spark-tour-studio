// The VR teleport gesture: a thrown arc from the controller, which lands where
// it first meets a surface. A straight pointer reaches the floor only when it
// is aimed down at it, and a far spot on level ground is then a grazing hit a
// few millimetres of hand tremor wide. An arc comes down onto the floor, so
// the visitor points where they want to go, up or level, and near and far
// spots are equally easy to hold. Coordinates are the voxel file's frame:
// metres, Y up.

import { teleportTarget } from './floor.mjs';
import { findClearSphere } from './flyer.mjs';

/** @typedef {import('./collision.mjs').VoxelCollision} VoxelCollision */
/** @typedef {import('./floor.mjs').Capsule} Capsule */
/** @typedef {{x: number, y: number, z: number}} Point */

/**
 * Shape of the arc for a visitor of ordinary size. With the controller about 1.1 m above the
 * floor, aiming level reaches 5 m, 20 degrees up reaches 10 m and 45 degrees up 13 m.
 */
export const TELEPORT_ARC = Object.freeze({
    /** Speed the arc leaves the controller with, in m/s. */
    speed: 11,
    /** Downward acceleration in m/s². */
    gravity: 9.8,
    /** Time between sample points in seconds: segments of 22 cm at the start of the arc. */
    step: 0.02,
    /** Longest flight in seconds. An arc that has met nothing by then ends in the air. */
    duration: 2.5
});

/** Most sample points an arc has, the first being its origin. */
export const TELEPORT_ARC_POINTS = Math.ceil(TELEPORT_ARC.duration / TELEPORT_ARC.step) + 1;

/**
 * @typedef {object} ArcTrace
 * @property {Float32Array} points Sample points as x, y, z triples, from the origin to where the
 * arc ended. A shared buffer that the next trace overwrites.
 * @property {number} count Number of points.
 * @property {Point | null} hit Where the arc met a surface, or null if it ended in the air.
 * @property {Point} from Start of the segment that hit (or of the last one).
 * @property {Point} direction Unit direction of that segment.
 * @property {number} length Length of that segment.
 */

const tracePoints = new Float32Array(TELEPORT_ARC_POINTS * 3);

/**
 * How far a flying visitor's head is moved from the position worked out for it to one where it
 * fits, in head radii. The arc is traced every frame while the visitor aims, so the search for
 * such a position is kept short.
 */
const NUDGE_REACH_RADII = 1.5;

/**
 * Follow the arc until it meets a surface.
 *
 * @param {(origin: Point, direction: Point, length: number) => Point | null | undefined} cast - First hit
 * along a segment, given its start, unit direction and length; nothing where the segment is clear.
 * @param {Point} origin - Where the arc starts: the controller.
 * @param {Point} direction - Where the controller points; any length.
 * @param {number} [unit] - Size of the visitor relative to the world. The whole arc scales with
 * it, so a visitor ten times the size reaches ten times as far with the same aim.
 * @param {number} [stride] - Sample steps covered by one cast. 1 follows the arc closely, which
 * voxel rays can afford. A caller whose cast is costly passes more: the arc is then tested as
 * that many times fewer, longer chords, and drawn with as many fewer points.
 * @returns {ArcTrace} The arc.
 */
export function traceTeleportArc(cast, origin, direction, unit = 1, stride = 1) {
    const scale = Number.isFinite(unit) && unit > 0 ? unit : 1;
    const norm = Math.hypot(direction.x, direction.y, direction.z);
    const points = tracePoints;
    points[0] = origin.x;
    points[1] = origin.y;
    points[2] = origin.z;
    const from = { x: origin.x, y: origin.y, z: origin.z };
    const along = { x: 0, y: -1, z: 0 };
    if (!(norm > 0) || ![origin.x, origin.y, origin.z, norm].every(Number.isFinite)) {
        return { points, count: 1, hit: null, from, direction: along, length: 0 };
    }
    const vx = (direction.x / norm) * TELEPORT_ARC.speed * scale;
    const vy = (direction.y / norm) * TELEPORT_ARC.speed * scale;
    const vz = (direction.z / norm) * TELEPORT_ARC.speed * scale;
    const half = 0.5 * TELEPORT_ARC.gravity * scale;

    const every = Math.max(1, Math.floor(stride) || 1);
    let count = 1;
    let length = 0;
    for (let i = every; i < TELEPORT_ARC_POINTS; i += every) {
        const t = i * TELEPORT_ARC.step;
        const x = origin.x + vx * t;
        const y = origin.y + vy * t - half * t * t;
        const z = origin.z + vz * t;
        const dx = x - from.x;
        const dy = y - from.y;
        const dz = z - from.z;
        length = Math.hypot(dx, dy, dz);
        along.x = dx / length;
        along.y = dy / length;
        along.z = dz / length;
        const hit = cast(from, along, length);
        if (hit) {
            points[count * 3] = hit.x;
            points[count * 3 + 1] = hit.y;
            points[count * 3 + 2] = hit.z;
            return { points, count: count + 1, hit: { x: hit.x, y: hit.y, z: hit.z }, from, direction: along, length };
        }
        points[count * 3] = x;
        points[count * 3 + 1] = y;
        points[count * 3 + 2] = z;
        count++;
        if (i + every < TELEPORT_ARC_POINTS) {
            from.x = x;
            from.y = y;
            from.z = z;
        }
    }
    return { points, count, hit: null, from, direction: along, length };
}

/**
 * @param {VoxelCollision} collision - The scene's collision.
 * @returns {(origin: Point, direction: Point, length: number) => Point | null} A segment cast on the voxels.
 */
const voxelCast = collision => (origin, direction, length) => collision.queryRay(origin.x, origin.y, origin.z, direction.x, direction.y, direction.z, length);

/**
 * @typedef {object} ArcTarget
 * @property {Float32Array} points The arc's sample points (see ArcTrace).
 * @property {number} count Number of points.
 * @property {boolean} hit Whether the arc met a surface. Without one there is nowhere to show a target.
 * @property {boolean} valid Whether the visitor can be put at the target.
 * @property {Point} surface Where the arc ended: on the surface it met, or in the air.
 * @property {Point} target Where the visitor goes when `valid`: the feet for walking, the head for
 * free fly. Otherwise the same as `surface`.
 */

/**
 * Where a teleport arc puts a walking visitor: the place to stand at the end of the arc.
 *
 * The arc's last segment is handed to `teleportTarget`, so the rules are the ones of a pointing
 * ray, applied where the arc comes down: ground that can be stood on is the target (moved clear
 * of a wall beside it), the base of a wall gives the floor at its foot, and a ceiling, a ledge
 * too narrow to stand on, the top of something with no room above it inside the grid, or open
 * air is refused. A walking visitor is never put outside the collision area.
 *
 * @param {VoxelCollision} collision - The scene's collision.
 * @param {Point} origin - Where the arc starts: the controller.
 * @param {Point} direction - Where the controller points; any length.
 * @param {Capsule} [capsule] - The walking capsule.
 * @param {number} [unit] - Size of the visitor relative to the world.
 * @returns {ArcTarget} The arc and its target; `target` is the feet position.
 */
export function walkTeleportArc(collision, origin, direction, capsule, unit = 1) {
    const arc = traceTeleportArc(voxelCast(collision), origin, direction, unit);
    if (!arc.hit) {
        const end = (arc.count - 1) * 3;
        const surface = { x: arc.points[end], y: arc.points[end + 1], z: arc.points[end + 2] };
        return { points: arc.points, count: arc.count, hit: false, valid: false, surface, target: surface };
    }
    // a hair further than the segment, so that rounding cannot make the second cast miss its hit
    const place = teleportTarget(collision, arc.from, arc.direction, arc.length + collision.voxelResolution * 0.01, capsule);
    const target = { x: place.x, y: place.y, z: place.z };
    return { points: arc.points, count: arc.count, hit: true, valid: place.valid, surface: arc.hit, target };
}

/**
 * Where a teleport arc puts a flying visitor: their head, clear of the surface the arc met.
 *
 * A flying visitor has no floor, only a head that must not be inside anything. On ground (a
 * surface that faces up) the first choice is to arrive as if standing on the spot, the head
 * `head.height` above it, which keeps the eye level a visitor expects when they point at
 * ground. Where the head does not fit there (a low ceiling, a visitor scaled up until their
 * head is above the collision area), and on a wall or a ceiling, it is put beside the surface
 * itself, a radius and a voxel off it. Either position is nudged to the nearest
 * clear one within reach of `findClearSphere`, and is taken only if a straight line from just
 * off the surface reaches it, so that the head never arrives on the far side of a ceiling or
 * a wall.
 *
 * @param {VoxelCollision} collision - The scene's collision.
 * @param {Point} origin - Where the arc starts: the controller.
 * @param {Point} direction - Where the controller points; any length.
 * @param {object} head - The visitor's head.
 * @param {number} head.radius - Radius of the sphere that must be clear.
 * @param {number} head.height - Height of the head above the visitor's own floor.
 * @param {number} [unit] - Size of the visitor relative to the world.
 * @returns {ArcTarget} The arc and its target; `target` is the head position.
 */
export function flyTeleportArc(collision, origin, direction, head, unit = 1) {
    const arc = traceTeleportArc(voxelCast(collision), origin, direction, unit);
    if (!arc.hit) {
        const end = (arc.count - 1) * 3;
        const surface = { x: arc.points[end], y: arc.points[end + 1], z: arc.points[end + 2] };
        return { points: arc.points, count: arc.count, hit: false, valid: false, surface, target: surface };
    }
    const hit = arc.hit;
    const normal = collision.querySurfaceNormal(hit.x, hit.y, hit.z, arc.direction.x, arc.direction.y, arc.direction.z);
    const res = collision.voxelResolution;
    const off = head.radius + res;
    // just off the surface, in the free space the arc came through
    const start = { x: hit.x + normal.nx * res * 0.5, y: hit.y + normal.ny * res * 0.5, z: hit.z + normal.nz * res * 0.5 };
    /** @type {(x: number, y: number, z: number) => Point | null} */
    const reachable = (x, y, z) => {
        const place = findClearSphere(collision, x, y, z, head.radius, NUDGE_REACH_RADII);
        if (!place) return null;
        const dx = place.x - start.x;
        const dy = place.y - start.y;
        const dz = place.z - start.z;
        const distance = Math.hypot(dx, dy, dz);
        return distance > 0 && collision.queryRay(start.x, start.y, start.z, dx / distance, dy / distance, dz / distance, distance) ? null : place;
    };
    const standing = normal.ny > 0.5 && Number.isFinite(head.height) && head.height > off ? reachable(hit.x, hit.y + head.height, hit.z) : null;
    const place = standing || reachable(hit.x + normal.nx * off, hit.y + normal.ny * off, hit.z + normal.nz * off);
    return { points: arc.points, count: arc.count, hit: true, valid: !!place, surface: hit, target: place || hit };
}
