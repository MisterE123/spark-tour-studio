// SPDX-License-Identifier: MIT
// Copyright (c) 2011-2026 PlayCanvas Ltd.
// Modelled on SuperSplat Viewer v1.44.0, commit 1f3e986b3278fb66b089d174df0319e42405ed14:
//   https://github.com/playcanvas/supersplat-viewer/blob/1f3e986b3278fb66b089d174df0319e42405ed14/src/cameras/walk-controller.ts
// Local changes: no camera, input frame or engine types (plain numbers in and
// out, and the position is the feet, not the eye); the caller gives a wanted
// velocity in place of per-frame input deltas; a step's motion is divided so
// that a fast walker cannot pass through a thin wall; a wall takes away the
// velocity that runs into it and reports contact for visitor feedback;
// the ground probe ignores a ray that meets ground
// above the capsule's bottom and one that looks past the edge of the ground
// to a lower level; sizes are options and can change while walking. The MIT
// notice that covers upstream's code is in
// licenses/SuperSplat-Viewer-LICENSE.txt.

// A visitor walking on voxel collision: an upright capsule that a spring holds
// above the floor. Coordinates are the voxel file's frame: metres, Y up.
//
// The capsule does not reach the floor. Its bottom hovers `hover` above the
// ground the probe finds, so a kerb, a stair or the lumps of a scanned floor
// lower than that pass under it, and a slope is only ground whose height
// changes. Nothing here knows about steps. The spring also keeps the eye from
// following every 5 cm voxel edge.

/** @typedef {import('./collision.mjs').VoxelCollision} VoxelCollision */

/** Length of one simulation step. The result does not depend on the display's frame rate. */
const FIXED_DT = 1 / 60;

/** Most steps one update runs, so a long pause is not replayed as a burst of motion. */
const MAX_STEPS = 10;

/**
 * Reach of the un-clip on teleport, in capsule radii: enough to free a capsule that clips a
 * surface, not to relocate one deep inside geometry, which is held instead.
 */
const UNCLIP_REACH_RADII = 3;

/**
 * Longest move between two collision checks, in capsule radii. A capsule that is clear and then
 * moves less than its radius still has its axis outside every solid voxel, so the push-out
 * sends it back the way it came and not out of the far side of a thin wall.
 */
const MAX_MOVE_RADII = 0.5;

/** Scratch push-out for the capsule queries. */
const push = { x: 0, y: 0, z: 0 };

/**
 * @typedef {object} WalkerOptions
 * @property {number} [height] Height of the visitor from the floor to the top of the capsule, in
 * metres. Default 1.6. The other sizes default in proportion to it.
 * @property {number} [radius] Capsule radius. Default 0.2.
 * @property {number} [hover] Gap the spring keeps between the floor and the capsule's bottom.
 * Anything lower than this is walked over without touching it, so this is the height of step the
 * walker always climbs; a ledge a quarter higher can be scrambled up at a run, and nothing much
 * above that. With the default radius, slopes up to about 40 degrees are climbed. Default
 * height / 8 (0.2).
 * @property {number} [eyeHeight] Height of the eye above the feet. Default height - hover / 2 (1.5).
 * @property {number} [gravity] Downward acceleration in m/s². Default 9.8.
 * @property {number} [jumpSpeed] Upward speed of a jump in m/s. Default 4. Zero disables jumping.
 * @property {number} [maxSpeed] Limit on the horizontal speed asked for, in m/s. Default none.
 * @property {number} [groundResponse] Time in seconds over which the horizontal velocity closes
 * most of the way to the wanted velocity on the ground. Zero follows it at once. Default 0.1.
 * @property {number} [airResponse] The same in the air, where there is less control. Default 0.5.
 * @property {number} [springStiffness] Stiffness of the hover spring, per unit mass. Default 800.
 * @property {number} [springDamping] Damping of the hover spring. Critical damping is about
 * 2 * sqrt(springStiffness). Default 57.
 * @property {number} [probeRange] How far below the feet ground still counts as within reach of
 * the spring. Beyond it the walker is falling. Default height / 2 (0.8).
 * @property {number} [floorSearch] How far below the walker a floor must be for a fall to be
 * allowed. With none that near, collision is held. Default the larger of 10 and 6.25 * height.
 */

/**
 * @typedef {object} WalkerInput
 * @property {number} [moveX] Wanted velocity along world X, in m/s.
 * @property {number} [moveZ] Wanted velocity along world Z, in m/s.
 * @property {boolean} [jump] Whether jump is pressed. A jump needs a release before the next.
 */

/**
 * A capsule that walks on voxel collision.
 *
 * `held` is the state to know about. Collision cannot free a capsule that starts inside
 * geometry (or outside the voxel grid, which is solid to a capsule: the grid's faces keep a
 * walker in), and has nothing for one over a void to land on, so in both cases the walker ignores
 * collision and stands on a level floor at the height it was put, free to walk in any direction.
 * Collision takes over at the first step where the capsule fits and has a floor below. The same
 * holds while no collision is attached at all.
 */
export class VoxelWalker {
    /**
     * @param {VoxelCollision | null} collision - The scene's collision, or null if it has not
     * loaded yet (assign `collision` when it has).
     * @param {WalkerOptions} [options] - Sizes and feel.
     */
    constructor(collision, options = {}) {
        /** @private */
        this._collision = collision;
        /** @private Feet position of the simulation, and of the step before for interpolation. */
        this._pos = { x: 0, y: 0, z: 0 };
        /** @private */
        this._prev = { x: 0, y: 0, z: 0 };
        /** @private */
        this._velocity = { x: 0, y: 0, z: 0 };
        /** Feet and opposing push at a wall in the last step.
         * A display frame can interpolate between steps without running one. */
        this.wallContact = { x: 0, y: 0, z: 0, nx: 0, nz: 0 };
        /** @private Interpolated outputs, refreshed by update and teleport. */
        this._position = { x: 0, y: 0, z: 0 };
        /** @private */
        this._eye = { x: 0, y: 0, z: 0 };
        /** @private */
        this._grounded = false;
        /** @private */
        this._jumping = false;
        /** @private */
        this._jumpHeld = false;
        /** @private A jump pressed in an update too short to run a step waits for the next step. */
        this._jumpPending = false;
        /** @private */
        this._accumulator = 0;
        /** @private Scratch for the ground probe's five ray heights. */
        this._probeHeights = [0, 0, 0, 0, 0];
        /** @private Height of the made-up floor while collision is held, else null. */
        this._heldFloorY = /** @type {number | null} */ (null);
        /** @private */
        this._options = /** @type {Required<WalkerOptions>} */ ({});
        this.configure(options);
        this.teleport(0, 0, 0);
    }

    /**
     * Set sizes and feel. Options left out take their defaults again, so pass the whole set.
     * May be called while walking, for a scene that scales the visitor: the feet stay where they
     * are, and collision is held if the new capsule does not fit there.
     *
     * @param {WalkerOptions} [options] - Sizes and feel.
     */
    configure(options = {}) {
        /** @type {(value: number | undefined, fallback: number) => number} */
        const positive = (value, fallback) => (typeof value === 'number' && value > 0 && value < Infinity ? value : fallback);
        /** @type {(value: number | undefined, fallback: number) => number} */
        const atLeastZero = (value, fallback) => (typeof value === 'number' && value >= 0 && value < Infinity ? value : fallback);
        const height = positive(options.height, 1.6);
        // a capsule is at least a sphere, and there must be some capsule above the hover gap
        const radius = Math.min(positive(options.radius, 0.2), height * 0.5);
        const hover = Math.min(atLeastZero(options.hover, height / 8), height - 2 * radius);
        this._options = {
            height,
            radius,
            hover,
            eyeHeight: positive(options.eyeHeight, height - hover / 2),
            gravity: atLeastZero(options.gravity, 9.8),
            jumpSpeed: atLeastZero(options.jumpSpeed, 4),
            maxSpeed: typeof options.maxSpeed === 'number' && options.maxSpeed >= 0 ? options.maxSpeed : Infinity,
            groundResponse: atLeastZero(options.groundResponse, 0.1),
            airResponse: atLeastZero(options.airResponse, 0.5),
            springStiffness: positive(options.springStiffness, 800),
            springDamping: atLeastZero(options.springDamping, 57),
            probeRange: positive(options.probeRange, height / 2),
            floorSearch: positive(options.floorSearch, Math.max(10, 6.25 * height))
        };
        if (this._collision && this._heldFloorY === null && !this._canEngage()) this._hold();
        this._publish(1);
    }

    /** @returns {Required<WalkerOptions>} The sizes and feel in use, defaults filled in. */
    get options() {
        return this._options;
    }

    /** @returns {VoxelCollision | null} The collision in use. */
    get collision() {
        return this._collision;
    }

    /**
     * Attach, replace or remove the collision. Collision usually arrives after the visitor can
     * already move, so whether it engages or is held is decided from where the walker is now.
     *
     * @param {VoxelCollision | null} value - The scene's collision.
     */
    set collision(value) {
        this._collision = value;
        this._engageOrHold();
    }

    /**
     * Feet position: the point on the floor under the visitor, interpolated between the last two
     * simulation steps for display, so it trails the simulation by up to one step, as upstream's
     * camera does. A live object that update and teleport overwrite; copy it to keep it.
     *
     * @returns {{x: number, y: number, z: number}} The feet.
     */
    get position() {
        return this._position;
    }

    /** @returns {{x: number, y: number, z: number}} Eye position, `eyeHeight` above the feet. Live. */
    get eye() {
        return this._eye;
    }

    /** @returns {{x: number, y: number, z: number}} Velocity in m/s. Live. */
    get velocity() {
        return this._velocity;
    }

    /** @returns {boolean} Whether the walker stands on ground (and so can jump). */
    get grounded() {
        return this._grounded;
    }

    /** @returns {boolean} Whether collision is being ignored: see the class description. */
    get held() {
        return this._heldFloorY !== null;
    }

    /**
     * Put the feet at a position and stop. If the capsule clips a surface there it is moved clear
     * by a short push; if it is deep inside geometry, or has no floor below, collision is held.
     * The walker does not look for a floor: a position above one falls to it. Use `standable`
     * from floor.mjs first to put a rough position onto the floor.
     *
     * @param {number} x - Feet X.
     * @param {number} y - Feet Y.
     * @param {number} z - Feet Z.
     */
    teleport(x, y, z) {
        const pos = this._pos;
        pos.x = x;
        pos.y = y;
        pos.z = z;
        this._velocity.x = 0;
        this._velocity.y = 0;
        this._velocity.z = 0;
        this._jumping = false;
        this._jumpHeld = false;
        this._jumpPending = false;
        this._accumulator = 0;
        if (this._collision) this._unclip(this._collision);
        this._engageOrHold();
        this._prev.x = pos.x;
        this._prev.y = pos.y;
        this._prev.z = pos.z;
        this._publish(1);
    }

    /**
     * Advance by a frame. Runs whole steps of 1/60 s and carries the remainder over, then sets
     * `position` and `eye` between the last two steps.
     *
     * @param {number} dt - Seconds since the last update.
     * @param {WalkerInput} [input] - What the visitor asks for.
     */
    update(dt, input = {}) {
        const moveX = Number.isFinite(input.moveX) ? /** @type {number} */ (input.moveX) : 0;
        const moveZ = Number.isFinite(input.moveZ) ? /** @type {number} */ (input.moveZ) : 0;
        const jump = !!input.jump;
        this._jumpPending = this._jumpPending || jump;

        if (dt > 0 && Number.isFinite(dt)) {
            this._accumulator = Math.min(this._accumulator + dt, MAX_STEPS * FIXED_DT);
        }
        // the small allowance keeps sixty updates of 1/60 s at sixty steps despite rounding
        while (this._accumulator >= FIXED_DT - 1e-9) {
            this._prev.x = this._pos.x;
            this._prev.y = this._pos.y;
            this._prev.z = this._pos.z;
            this._step(FIXED_DT, moveX, moveZ, this._jumpPending);
            // a press that started a step has been seen; a held button keeps reporting itself
            this._jumpPending = jump;
            this._accumulator = Math.max(0, this._accumulator - FIXED_DT);
        }
        this._publish(this._accumulator / FIXED_DT);
    }

    /**
     * @param {number} alpha - Fraction of the way from the previous step to the current one.
     * @private
     */
    _publish(alpha) {
        const a = this._prev;
        const b = this._pos;
        const position = this._position;
        position.x = a.x + (b.x - a.x) * alpha;
        position.y = a.y + (b.y - a.y) * alpha;
        position.z = a.z + (b.z - a.z) * alpha;
        this._eye.x = position.x;
        this._eye.y = position.y + this._options.eyeHeight;
        this._eye.z = position.z;
    }

    /**
     * One fixed step.
     *
     * @param {number} dt - Step length in seconds.
     * @param {number} moveX - Wanted velocity along X.
     * @param {number} moveZ - Wanted velocity along Z.
     * @param {boolean} jump - Whether jump is pressed.
     * @private
     */
    _step(dt, moveX, moveZ, jump) {
        this.wallContact.nx = this.wallContact.nz = 0;
        const o = this._options;
        const pos = this._pos;
        const vel = this._velocity;

        // engage held collision as soon as the capsule reaches space it fits in, over a floor
        if (this._heldFloorY !== null && this._collision && this._canEngage()) {
            this._heldFloorY = null;
        }

        let ground = this._probeGround();

        // Nothing in reach below, and nothing further down either: this is a hole in the
        // collision or the edge of it, and falling would leave the scene. Hold instead and walk
        // on at this level until there is floor below again.
        if (ground === null && this._collision && !this._floorBelow()) {
            this._hold();
            ground = this._heldFloorY;
        }

        // jump (require release before re-triggering)
        if (vel.y < 0) {
            this._jumping = false;
        }
        if (jump && !this._jumping && this._grounded && !this._jumpHeld && o.jumpSpeed > 0) {
            this._jumping = true;
            vel.y = o.jumpSpeed;
            this._grounded = false;
        }
        this._jumpHeld = jump;

        // vertical force: spring-damper when ground is in reach, gravity when airborne
        if (ground !== null && !this._jumping) {
            const displacement = pos.y - ground;
            if (displacement > o.hover * 0.5) {
                // well above the ground (a jump or a ledge): fall, and stop exactly on arrival so
                // that a fast fall neither overshoots into the floor nor bounces on the spring
                vel.y -= o.gravity * dt;
                if (pos.y + vel.y * dt <= ground) {
                    pos.y = ground;
                    vel.y = 0;
                }
                this._grounded = false;
            } else {
                // at or near the ground (walking, steps, slopes): the spring tracks it
                vel.y += (-o.springStiffness * displacement - o.springDamping * vel.y) * dt;
                this._grounded = true;
            }
        } else {
            vel.y -= o.gravity * dt;
            this._grounded = false;
        }
        // The landing above sees the ground only within probeRange below the feet, so a step's
        // fall has to be shorter than that.
        vel.y = Math.max(vel.y, (-0.9 * o.probeRange) / dt);

        // horizontal: close in on the wanted velocity, quickly on the ground and slowly in the air
        let wantX = moveX;
        let wantZ = moveZ;
        const wantSpeed = Math.hypot(wantX, wantZ);
        if (wantSpeed > o.maxSpeed) {
            wantX *= o.maxSpeed / wantSpeed;
            wantZ *= o.maxSpeed / wantSpeed;
        }
        const response = this._grounded ? o.groundResponse : o.airResponse;
        const blend = response > 0 ? 1 - Math.exp(-dt / response) : 1;
        vel.x += (wantX - vel.x) * blend;
        vel.z += (wantZ - vel.z) * blend;

        // move, checking collision often enough that no wall is skipped
        const moveLength = Math.hypot(vel.x, vel.y, vel.z) * dt;
        const parts = Math.max(1, Math.ceil(moveLength / (o.radius * MAX_MOVE_RADII)));
        const part = dt / parts;
        for (let i = 0; i < parts; i++) {
            pos.x += vel.x * part;
            pos.y += vel.y * part;
            pos.z += vel.z * part;
            this._checkCollision();
        }
    }

    /**
     * Capsule centre height and the half-length of its inner segment, for the collision queries.
     * The capsule spans from `hover` above the feet to `height` above them.
     *
     * @param {number} feetY - Feet height.
     * @returns {number} Height of the capsule's centre.
     * @private
     */
    _capsuleCentre(feetY) {
        return feetY + (this._options.hover + this._options.height) * 0.5;
    }

    /**
     * @returns {number} Half the length of the capsule's inner segment.
     * @private
     */
    _capsuleHalf() {
        const o = this._options;
        return Math.max(0, (o.height - o.hover) * 0.5 - o.radius);
    }

    /**
     * Push the capsule out of what it overlaps: walls, ceilings, and the floor as a fallback when
     * the spring has not caught a landing.
     *
     * @private
     */
    _checkCollision() {
        if (!this._collision || this._heldFloorY !== null) return;
        const pos = this._pos;
        const vel = this._velocity;
        if (!this._collision.queryCapsule(pos.x, this._capsuleCentre(pos.y), pos.z, this._capsuleHalf(), this._options.radius, push)) return;
        pos.x += push.x;
        pos.y += push.y;
        pos.z += push.z;

        // wall: drop the part of the horizontal velocity that runs into it, so the walker slides
        // along and `velocity` reports the motion it really has (upstream keeps pressing)
        const wallSq = push.x * push.x + push.z * push.z;
        if (wallSq > 1e-12) {
            const into = (vel.x * push.x + vel.z * push.z) / wallSq;
            if (into < 0) {
                const contact = this.wallContact;
                contact.x = pos.x;
                contact.y = pos.y;
                contact.z = pos.z;
                contact.nx += push.x;
                contact.nz += push.z;
                vel.x -= into * push.x;
                vel.z -= into * push.z;
            }
        }

        // ceiling: cancel upward velocity
        if (push.y < 0 && vel.y > 0) {
            vel.y = 0;
        }
        // airborne floor contact: grounded, as a safety net under the spring
        if (!this._grounded && push.y > 0 && vel.y < 0) {
            vel.y = 0;
            this._grounded = true;
        }
    }

    /**
     * Height of the ground under the capsule, averaged over five downward rays (the centre and
     * four on the capsule's rim) so that the spring gets a smoother target than single voxels.
     *
     * Two things differ from upstream, which averages every ray that hits anything.
     *
     * The rays start at the centre of the capsule's lower end, not at its bottom, and a ray that
     * meets geometry above the capsule's bottom is ignored: that is an obstacle for the capsule
     * to collide with, not ground to stand on. Upstream's rays start at the bottom, and one that
     * starts inside geometry counts as ground there. A rim ray does when the capsule is against
     * a wall, which lifts the walker by a fifth of the hover height each time it touches a wall
     * and holds it up over a drop beside one. Starting higher, with a little slack on "above",
     * keeps a ray usable when the capsule's bottom has sunk to the floor's surface.
     *
     * A ray that finds ground more than the hover height below the highest ground found is left
     * out: it looks past the edge of what the walker stands on, at a lower level. Averaged in, it
     * sinks the walker by a fifth of the drop along the edge of every kerb and platform, and on
     * a ramp with an open side that is enough to run the capsule into the ramp ahead. Ground
     * within a step of the highest is still averaged, which is what smooths stairs and slopes.
     *
     * @returns {number | null} Ground height, or null with none in reach.
     * @private
     */
    _probeGround() {
        if (this._heldFloorY !== null) return this._heldFloorY;
        const collision = this._collision;
        if (!collision) return null;

        const o = this._options;
        const pos = this._pos;
        const r = o.radius;
        const lift = o.hover + r;
        const oy = pos.y + lift;
        const range = lift + o.probeRange;

        // ground up to the capsule's bottom, and a tenth of the hover more so that a step of
        // exactly the hover height counts whichever way the spring is swaying
        const obstacle = pos.y + o.hover * 1.1;
        const heights = this._probeHeights;
        let highest = -Infinity;
        for (let i = 0; i < 5; i++) {
            let ox = pos.x;
            let oz = pos.z;
            if (i === 1) ox -= r;
            else if (i === 2) ox += r;
            else if (i === 3) oz += r;
            else if (i === 4) oz -= r;

            const hit = collision.queryRay(ox, oy, oz, 0, -1, 0, range);
            heights[i] = hit && hit.y <= obstacle ? hit.y : -Infinity;
            if (heights[i] > highest) highest = heights[i];
        }
        if (highest === -Infinity) return null;

        let total = 0;
        let hits = 0;
        // the allowance keeps a step of exactly the hover height in the average
        const lowest = highest - o.hover - 1e-6;
        for (let i = 0; i < 5; i++) {
            if (heights[i] >= lowest) {
                total += heights[i];
                hits++;
            }
        }
        return total / hits;
    }

    /**
     * @returns {boolean} Whether there is anything to land on within `floorSearch` below.
     * @private
     */
    _floorBelow() {
        const o = this._options;
        const pos = this._pos;
        const lift = o.hover + o.radius;
        return !!(/** @type {VoxelCollision} */ (this._collision).queryRay(pos.x, pos.y + lift, pos.z, 0, -1, 0, lift + o.floorSearch));
    }

    /**
     * @param {number} x - Feet X.
     * @param {number} y - Feet Y.
     * @param {number} z - Feet Z.
     * @returns {boolean} Whether the capsule fits there without touching geometry.
     * @private
     */
    _capsuleClear(x, y, z) {
        return !(/** @type {VoxelCollision} */ (this._collision).queryCapsule(x, this._capsuleCentre(y), z, this._capsuleHalf(), this._options.radius, push));
    }

    /**
     * @returns {boolean} Whether collision can take over here: the capsule fits and has a floor below.
     * @private
     */
    _canEngage() {
        const pos = this._pos;
        return this._capsuleClear(pos.x, pos.y, pos.z) && this._floorBelow();
    }

    /**
     * Free a capsule that clips a surface: move it by the push-out of one capsule query, if that
     * is short and leaves it clear. Otherwise it stays, and collision will be held.
     *
     * @param {VoxelCollision} collision - The collision.
     * @private
     */
    _unclip(collision) {
        const pos = this._pos;
        const radius = this._options.radius;
        if (!collision.queryCapsule(pos.x, this._capsuleCentre(pos.y), pos.z, this._capsuleHalf(), radius, push)) return;
        const reach = radius * UNCLIP_REACH_RADII;
        if (push.x * push.x + push.y * push.y + push.z * push.z > reach * reach) return;
        const x = pos.x + push.x;
        const y = pos.y + push.y;
        const z = pos.z + push.z;
        if (!this._capsuleClear(x, y, z)) return;
        pos.x = x;
        pos.y = y;
        pos.z = z;
    }

    /**
     * Decide afresh, from the current position, whether collision is in force.
     *
     * @private
     */
    _engageOrHold() {
        this.wallContact.nx = this.wallContact.nz = 0;
        if (this._collision && this._canEngage()) {
            this._heldFloorY = null;
            this._grounded = false;
        } else {
            this._hold();
        }
    }

    /**
     * Ignore collision and stand on a level floor at the current height.
     *
     * @private
     */
    _hold() {
        this._heldFloorY = this._pos.y;
        this._velocity.y = 0;
        this._jumping = false;
        this._grounded = true;
    }
}
