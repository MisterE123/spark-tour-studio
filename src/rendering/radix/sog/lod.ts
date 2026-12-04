// SPDX-License-Identifier: MIT
// Copyright (c) 2026 WORLD LABS TECHNOLOGIES, INC.
// Adapted from https://github.com/sparkjsdev/radix/blob/d28c7d31790dff721c5868b1ded17ce95dbc88da/examples/sogs/lod.ts
// Local changes: imports, validation, cancellation and resource ownership. See ../README.md.
/*!
 * The PlayCanvas engine, https://github.com/playcanvas/engine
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
 * The above copyright notice and this permission notice shall be included in
 * all copies or substantial portions of the Software.
 *
 * THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
 * IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
 * FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
 * AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
 * LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
 * OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN
 * THE SOFTWARE.
 */
// SOG LoD scenes (PlayCanvas's lod-meta.json, written by splat-transform):
// a tree of bounds whose leaves each name, per level (0 finest), a range
// { file, offset, count } of one of the scene's SOG files (unbundled
// meta.json folders, named <level>_<unit>, many leaves per file), plus an
// optional environment SOG drawn whole. parseLod flattens the leaves into
// typed arrays; selectLevels picks a level per leaf from the camera, after
// PlayCanvas's GSplatOctreeInstance and GSplatBudgetBalancer (engine
// 2.23): the distance to the leaf's box (longer behind the camera, scaled
// by the field of view) against thresholds s * baseDistance * multiplier^i,
// clamped to a range, with one scale s for the whole scene fitted to the
// splat budget: in "target" mode the largest s that fits (detail rises to
// fill the budget), in "limit" mode the same but at most 1 (the distances
// are the most detail allowed).
import {sogResourceUrl, type SogModel} from './sog.js';
import {inspectSogLod} from '../../../../shared/sog-metadata.mjs';
import {guardedXrEntryBudget, type RadixCoveragePolicy} from '../../../../shared/radix-performance.mjs';
import {XR_GUARD_ANGLE, type StereoCoverage} from './stereo-coverage.js';
import {finishVisibleSurfaces} from './visible-upgrade.js';

interface RawNode {
  bound: { min: number[]; max: number[] };
  children?: RawNode[];
  lods?: Record<string, { file: number; offset: number; count: number }>;
}

interface RawLodMeta {
  lodLevels: number;
  filenames: string[];
  environment?: string | null;
  tree: RawNode;
  counts?: number[];
}

export interface SogLodTree {
  url: string;
  levels: number;
  // Absolute meta.json URLs, and the level each one holds
  files: string[];
  fileLevel: Int8Array;
  // How the whole scene was trained, for every file it streams (absent: each
  // file's own meta.json says)
  model?: SogModel;
  environment?: string;
  leaves: number;
  // Per leaf: min xyz, max xyz
  bounds: Float32Array;
  // Per leaf and level (leaf * levels + level): the range, file -1 for none
  file: Int32Array;
  offset: Uint32Array;
  count: Uint32Array;
  min: [number, number, number];
  max: [number, number, number];
  // Splats of all leaves per level, and what the file says they are
  levelTotals: number[];
  counts?: number[];
}

// "target": detail rises until the budget is used; "limit": the distances
// decide and the budget only lowers detail
export type BudgetMode = "target" | "limit";

export interface LodSettings {
  baseDistance: number;
  multiplier: number;
  rangeMin: number;
  rangeMax: number;
  behindPenalty: number;
  // Splats selected (0: none; target: the finest everywhere, limit: the
  // distances alone)
  splatBudget: number;
  coverage: RadixCoveragePolicy;
  discountXrEntryRear?: boolean;
  // Prioritize upgrades toward the view when eligible detail exceeds the budget.
  viewPriority?: boolean;
  // Prefer broad nearby surfaces during free-navigation stereo budget fits.
  preferNearbySurfaces?: boolean;
  budgetMode: BudgetMode;
  // Levels coarser than the selected one a leaf may show while the
  // selected one loads (the finest resident in that window; 0: the
  // selected one only, else what it showed before)
  underfillLimit: number;
  // Most splats of loaded files kept on the GPU
  residentBudget: number;
  // Re-select after the camera moves this far (object units) or turns this
  // many degrees (turning only matters through behindPenalty)
  updateDistance: number;
  updateAngle: number;
  freeze: boolean;
  colorLevels: boolean;
}

// After PlayCanvas's streaming examples, but the budget caps rather than
// fills: a filled budget is often more than the GPU (or the CPU sort's
// sort and upload) keeps at frame rate while flying, where the distances'
// own selection is often well under it
export function defaultLodSettings(cpuSort: boolean): LodSettings {
  return {
    baseDistance: 5, multiplier: 3, rangeMin: 0, rangeMax: 7, behindPenalty: 2,
    splatBudget: cpuSort ? 2_000_000 : 4_000_000, budgetMode: "limit", coverage: {mode: 'whole-scene'}, underfillLimit: 5, residentBudget: 16_000_000,
    updateDistance: 0.5, updateAngle: 90, freeze: false, colorLevels: false,
  };
}

// The distance scale of a perspective camera's field of view against
// PlayCanvas's reference 45 degrees (vertical), by the narrower of the two
// half angles: wider views see leaves smaller, so farther
export function fovScale(fov: number, aspect: number): number {
  const tanHalfV = Math.tan((fov * Math.PI) / 360);
  const tanHalfH = tanHalfV * (aspect > 0 && Number.isFinite(aspect) ? aspect : 1);
  return Math.min(tanHalfV, tanHalfH) / Math.tan(Math.PI / 8);
}

export function parseLod(json: unknown, url: string): SogLodTree {
  const {leaves: raw, fileLevel, model} = inspectSogLod(json) as {leaves: RawNode[]; fileLevel: Int8Array; model?: SogModel};
  const meta = json as RawLodMeta;
  const levels = meta.lodLevels;
  const urls = meta.filenames.map(name => sogResourceUrl(name, url));

  const leaves = raw.length;
  const bounds = new Float32Array(leaves * 6);
  const file = new Int32Array(leaves * levels).fill(-1);
  const offset = new Uint32Array(leaves * levels);
  const count = new Uint32Array(leaves * levels);
  const levelTotals = new Array<number>(levels).fill(0);
  raw.forEach((node, leaf) => {
    bounds.set(node.bound.min, leaf * 6);
    bounds.set(node.bound.max, leaf * 6 + 3);
    for (const [key, range] of Object.entries(node.lods!)) {
      const level = Number(key);
      if (range.count === 0) continue;
      const at = leaf * levels + level;
      file[at] = range.file;
      offset[at] = range.offset;
      count[at] = range.count;
      levelTotals[level] += range.count;
    }
  });

  return {
    url,
    levels,
    files: urls,
    fileLevel,
    ...(model ? {model} : {}),
    environment: meta.environment ? sogResourceUrl(meta.environment, url) : undefined,
    leaves,
    bounds,
    file,
    offset,
    count,
    min: meta.tree.bound.min as [number, number, number],
    max: meta.tree.bound.max as [number, number, number],
    levelTotals,
    counts: meta.counts,
  };
}

// The level of `leaf` nearest `level` that it has, coarser first; -1 if none
export function availableLevel(tree: SogLodTree, leaf: number, level: number): number {
  const base = leaf * tree.levels;
  for (let l = level; l < tree.levels; l += 1) {
    if (tree.file[base + l] >= 0) {
      return l;
    }
  }
  for (let l = level - 1; l >= 0; l -= 1) {
    if (tree.file[base + l] >= 0) {
      return l;
    }
  }
  return -1;
}

export interface Vec3Like {
  x: number;
  y: number;
  z: number;
}

// Every leaf's levels over a level range: band b (0 finest) is level
// rangeMin + b, snapped to a level the leaf has (availableLevel), with its
// splats; a leaf missing a level repeats a neighbor, so that band step
// changes nothing
export interface LevelChains {
  rangeMin: number;
  span: number;
  // Per leaf and band (leaf * span + b); level -1: the leaf has none
  level: Int8Array;
  count: Float64Array;
  // Splats of all leaves at the finest and the coarsest band
  finest: number;
  coarsest: number;
}

const chainCache = new WeakMap<SogLodTree, LevelChains>();

export function levelChains(tree: SogLodTree, rangeMin: number, rangeMax: number): LevelChains {
  rangeMax = Math.max(0, Math.min(rangeMax, tree.levels - 1));
  rangeMin = Math.max(0, Math.min(rangeMin, rangeMax));
  const cached = chainCache.get(tree);
  if (cached && cached.rangeMin === rangeMin && cached.span === rangeMax - rangeMin + 1) {
    return cached;
  }
  const span = rangeMax - rangeMin + 1;
  const level = new Int8Array(tree.leaves * span);
  const count = new Float64Array(tree.leaves * span);
  let finest = 0;
  let coarsest = 0;
  for (let leaf = 0; leaf < tree.leaves; leaf += 1) {
    for (let b = 0; b < span; b += 1) {
      const l = availableLevel(tree, leaf, rangeMin + b);
      level[leaf * span + b] = l;
      count[leaf * span + b] = l >= 0 ? tree.count[leaf * tree.levels + l] : 0;
    }
    finest += count[leaf * span];
    coarsest += count[leaf * span + span - 1];
  }
  const chains = { rangeMin, span, level, count, finest, coarsest };
  chainCache.set(tree, chains);
  return chains;
}

export interface Vec3Like {
  x: number;
  y: number;
  z: number;
}

// The budget fit's axis: ln s over [-48, 48] in BINS bins (any scene's
// switch points fall inside; ones outside share an end bin), the bin that
// runs out of budget split again into BINS sub-bins. s = 1 falls on the
// edge of bin BINS / 2, so limit mode keeps the configured distances
// exactly.
const BINS = 1024;
const LOG_MIN = -48;
const BIN_SCALE = BINS / 96;
const UNIT_BIN = BINS / 2;
// Half an octave of distance separates two otherwise competing upgrades.
const RETAIN_DISTANCE_FACTOR = Math.SQRT2;
const RETAIN_BINS = Math.log(RETAIN_DISTANCE_FACTOR) * BIN_SCALE;
const histogram = new Float64Array(BINS);
let logDistances = new Float64Array(0);
let viewLogDistances = new Float64Array(0);
let monoForeground = new Uint8Array(0);
let finestAllowedBand = new Uint8Array(0);
let omittedLeaves = new Uint8Array(0);

const binOf = (x: number) => Math.min(BINS - 1, Math.max(0, Math.floor(x)));
const billedBand = (level:number, first:number, span:number) => Math.max(0,Math.min(span-1,level-first));

// A soft center cone in the camera's viewing direction. As in Spark's
// traversal, interpolate in cosine space. SOG offers a center per region.
const INNER_COS = Math.cos(20 * Math.PI / 180);
const OUTER_COS = Math.cos(55 * Math.PI / 180);
const FOCUS_SLOPE = Math.tan(6 * Math.PI / 180);
// Keep the entire forward hemisphere plus space for head motion between selections.
const REAR_GUARD_SIN = Math.sin(XR_GUARD_ANGLE * Math.PI / 180);
function behindHead(bounds: Float32Array, b: number, eye: Vec3Like, forward: Vec3Like, margin: number): boolean {
  const x0 = bounds[b] - eye.x, x1 = bounds[b + 3] - eye.x;
  const y0 = bounds[b + 1] - eye.y, y1 = bounds[b + 4] - eye.y;
  const z0 = bounds[b + 2] - eye.z, z1 = bounds[b + 5] - eye.z;
  // The most forward corner bounds the depth of every point, including boxes
  // that straddle an eye or the viewing plane despite a rear-facing center.
  const depth = Math.max(x0 * forward.x, x1 * forward.x)
    + Math.max(y0 * forward.y, y1 * forward.y) + Math.max(z0 * forward.z, z1 * forward.z);
  if (depth >= -margin) return false;
  const farthest = Math.sqrt(Math.max(x0 * x0, x1 * x1) + Math.max(y0 * y0, y1 * y1) + Math.max(z0 * z0, z1 * z1));
  return depth < -margin - REAR_GUARD_SIN * farthest;
}
function viewWeight(cosAngle: number): number {
  if (cosAngle >= INNER_COS) return 1;
  if (cosAngle > OUTER_COS) return 0.35 + 0.65 * (cosAngle - OUTER_COS) / (INNER_COS - OUTER_COS);
  return 0.10 + 0.25 * Math.max(0, cosAngle) / OUTER_COS;
}

const XR_FOCUS_WIDTH = Math.tan(6 * Math.PI / 180);
const XR_FOCUS_STRENGTH = .88;

function cameraPriorityDistance(bounds: Float32Array, b: number, eye: Vec3Like, forward: Vec3Like, nearest: number, penalty: number, useForwardIntersection: boolean, xrFocus?: { minDepth: number; slopeSq: number }): number {
  const cx = (bounds[b] + bounds[b + 3]) / 2 - eye.x;
  const cy = (bounds[b + 1] + bounds[b + 4]) / 2 - eye.y;
  const cz = (bounds[b + 2] + bounds[b + 5]) / 2 - eye.z;
  const centerDistance = Math.sqrt(cx * cx + cy * cy + cz * cz);
  if (xrFocus) {
    xrFocus.minDepth = Math.max(.03, .10 * centerDistance);
    xrFocus.slopeSq = Infinity;
  }
  // Several boxes can contain the eye. Their centers distinguish a nearby
  // surface from the far side of an overlapping region.
  const distance = Math.max(nearest, 0.35 * centerDistance);
  if (penalty === 0 || centerDistance === 0) return distance;
  const depth = cx * forward.x + cy * forward.y + cz * forward.z;
  const angular = 1 + penalty * (1 / viewWeight(depth / centerDistance) - 1);
  const hx = (bounds[b + 3] - bounds[b]) / 2;
  const hy = (bounds[b + 4] - bounds[b + 1]) / 2;
  const hz = (bounds[b + 5] - bounds[b + 2]) / 2;
  const far = depth + Math.abs(forward.x) * hx + Math.abs(forward.y) * hy + Math.abs(forward.z) * hz;
  const peripheral = distance * angular;
  const onAxis = 1 / (1 + Math.min(1, penalty));
  function sampleXrFocus(probe: number): void {
    if (!xrFocus || probe < xrFocus.minDepth || probe > far) return;
    const dx = Math.max(0, Math.abs(cx - probe * forward.x) - hx);
    const dy = Math.max(0, Math.abs(cy - probe * forward.y) - hy);
    const dz = Math.max(0, Math.abs(cz - probe * forward.z) - hz);
    xrFocus.slopeSq = Math.min(xrFocus.slopeSq, (dx * dx + dy * dy + dz * dz) / (probe * probe));
  }
  if (xrFocus) {
    sampleXrFocus(Math.max(xrFocus.minDepth, depth));
    sampleXrFocus(far);
  }
  function rankAt(probe: number, focusDistance: number): number {
    if (probe <= 0) return peripheral;
    const mx = Math.max(0, Math.abs(cx - probe * forward.x) - hx);
    const my = Math.max(0, Math.abs(cy - probe * forward.y) - hy);
    const mz = Math.max(0, Math.abs(cz - probe * forward.z) - hz);
    const width = probe * FOCUS_SLOPE;
    const focus = Math.exp(-0.5 * (mx * mx + my * my + mz * mz) / (width * width));
    return (1 - focus) * peripheral + focus * focusDistance * onAxis;
  }
  // The center-depth sample keeps broad regions stable during small turns.
  // A long or thin region can cross the viewing ray well before or after that
  // depth. Also sample its three facing planes: the last plane crossed is the
  // actual entry for a hit, and a near miss retains the same soft edge.
  let best = rankAt(Math.max(distance, depth), distance);
  if (useForwardIntersection) {
    // A loose region can contain the viewer while the visible face is close.
    // Its incoming faces are behind the viewer, so use the forward exit in
    // that case. Otherwise use the first genuine hit along the head ray.
    let entry = 0, exit = Infinity;
    function intersectAxis(center: number, half: number, direction: number) {
      if (direction === 0) {
        if (Math.abs(center) > half) exit = -Infinity;
        return;
      }
      const a = (center - half) / direction, b = (center + half) / direction;
      if (xrFocus && Math.abs(direction) >= 1e-9) {
        sampleXrFocus(a);
        sampleXrFocus(b);
      }
      entry = Math.max(entry, Math.min(a, b));
      exit = Math.min(exit, Math.max(a, b));
    }
    intersectAxis(cx, hx, forward.x);
    intersectAxis(cy, hy, forward.y);
    intersectAxis(cz, hz, forward.z);
    if (exit > entry) {
      best = Math.min(best, (entry || exit) * onAxis);
      // A loose eye-containing box can hit its forward face before a probe
      // based on its distant centroid. Keep that real foreground hit.
      if (xrFocus && entry === 0 && exit < xrFocus.minDepth) {
        xrFocus.minDepth = Math.max(.03, .10 * exit);
        xrFocus.slopeSq = 0;
      }
    }
  }
  // A region can reach the foreground even when it has a long side. Its
  // thickness and the depth of any rearward center keep a thin box that
  // barely protrudes past the eye from receiving a near-zero focus distance.
  const near = Math.max(nearest, 0.35 * Math.max(-depth, Math.min(centerDistance, hx, hy, hz)));
  function consider(probe: number): void {
    if (probe * onAxis < best) best = Math.min(best, rankAt(probe, probe));
  }
  consider(near);
  if (far <= near) return best;
  consider(far);
  function face(center: number, half: number, direction: number): void {
    if (direction === 0) return;
    const crossing = (center - Math.sign(direction) * half) / direction;
    if (crossing > near && crossing < far) consider(crossing);
  }
  face(cx, hx, forward.x);
  face(cy, hy, forward.y);
  face(cz, hz, forward.z);
  return best;
}

// The level of every leaf into `out` for a camera at `eye` looking along
// unit `forward` (both in the tree's space) with field-of-view scale
// `fov` (fovScale), and its distance (longer behind the camera, scaled by
// the field of view) into `d`; returns the splats selected. Under immersive
// budget pressure, -1 omits a range outside guarded stereo coverage. headMargin is in tree units.
// During continuous motion, previous is a separate snapshot of the last
// selection for this asset. Omit it for a fresh view or settings change.
//
// A leaf at distance d is at band 1 + floor(log_m(d / (s * base))),
// clamped to the range: finer than band L + 1 exactly when
// ln s > ln(d / base) - L ln m (with L counted from rangeMin). All those
// switch points lie on one ln s axis, so a histogram of the splats each
// one adds, summed from the coarsest end, finds the largest s within the
// budget. The first unaffordable sub-bin ends the primary fit. Camera
// priority can finish nearby partially refined regions using spare slots.
export function selectLevels(tree: SogLodTree, eye: Vec3Like, forward: Vec3Like, s: LodSettings, out: Int8Array, d: Float32Array, fov = 1, headMargin = 0, previous?: Int8Array, stereo?: StereoCoverage, stats?: { guardedCoverageSplats?: number }, live?: {chains:LevelChains;rankScale:Float32Array;centerSupport:Float32Array;protectedDonors?:Uint8Array}): number {
  const { leaves, bounds } = tree;
  const chains = live?.chains ?? levelChains(tree, s.rangeMin, s.rangeMax);
  const { span, rangeMin } = chains;
  const canTrimCoverage = s.coverage.mode === 'guarded-view' && Number.isFinite(headMargin);
  const stereoPriority = canTrimCoverage && stereo?.active ? stereo : undefined;
  const stereoFocus = s.viewPriority ? stereoPriority : undefined;
  const penalty = Math.max(0, s.behindPenalty - 1);
  const xrFocus = stereoFocus && penalty > 0 ? { minDepth: 0, slopeSq: Infinity } : undefined;
  const monoPriority = s.coverage.mode !== 'guarded-view' && s.viewPriority && penalty > 0 && stereo?.mono ? stereo : undefined;
  const logBase = Math.log(Math.max(1e-6, s.baseDistance));
  const logMultiplier = Math.log(Math.max(1.2, s.multiplier));
  // Bins per band step
  const step = logMultiplier * BIN_SCALE;

  if (logDistances.length < leaves) {
    logDistances = new Float64Array(leaves);
  }
  if (s.viewPriority && viewLogDistances.length < leaves) {
    viewLogDistances = new Float64Array(leaves);
  }
  if (monoPriority && monoForeground.length < leaves) monoForeground = new Uint8Array(leaves);
  if ((s.viewPriority || canTrimCoverage || live) && finestAllowedBand.length < leaves) {
    finestAllowedBand = new Uint8Array(leaves);
  }
  if (stereoFocus && omittedLeaves.length < leaves) omittedLeaves = new Uint8Array(leaves);
  for (let leaf = 0; leaf < leaves; leaf += 1) {
    const b = leaf * 6;
    const dx = Math.max(bounds[b], Math.min(eye.x, bounds[b + 3])) - eye.x;
    const dy = Math.max(bounds[b + 1], Math.min(eye.y, bounds[b + 4])) - eye.y;
    const dz = Math.max(bounds[b + 2], Math.min(eye.z, bounds[b + 5])) - eye.z;
    const nearest = Math.sqrt(dx * dx + dy * dy + dz * dz);
    let distance = nearest;
    // Toward the box's nearest point: 0 side-on, 1 straight behind
    if (penalty > 0 && distance > 0.01) {
      const facing = (dx * forward.x + dy * forward.y + dz * forward.z) / distance;
      if (facing < 0) {
        distance *= 1 - facing * penalty;
      }
    }
    distance *= fov;
    d[leaf] = distance;
    // In bins: the leaf's switch point leaving band b for b - 1 is at
    // position - (rangeMin + b - 1) * step
    logDistances[leaf] = (Math.log(Math.max(distance, 1e-6)) - logBase - LOG_MIN) * BIN_SCALE;
    if (s.viewPriority) {
      if (stereoFocus) {
        // Both eyes can prove omission even before the distance-based fit.
        // The pager orders base files independently of any omitted leaf's rank.
        const outside = stereoFocus.outside(bounds, b, headMargin);
        omittedLeaves[leaf] = Number(outside);
        if (outside) continue;
      }
      const near = nearest * fov < 2 * s.baseDistance;
      const monoVisible = monoPriority && near && monoPriority.visibleInMono(bounds, b);
      if (monoPriority) monoForeground[leaf] = Number(monoVisible);
      const inStereoView = stereoPriority && (near || xrFocus) && !stereoPriority.outside(bounds, b, 0);
      const focus = inStereoView ? xrFocus : undefined;
      let rankDistance = cameraPriorityDistance(bounds, b, eye, forward, nearest, penalty, !!stereoPriority || !!monoVisible, focus) * fov;
      let broadStereoRank = Infinity;
      if (monoVisible || near && inStereoView) {
        // A floor or wall can fill the close viewport while its loose box center
        // points sideways or behind the head. Give that foreground extent a
        // competing rank without giving a large box a zero distance.
        const cx = (bounds[b] + bounds[b + 3]) / 2 - eye.x;
        const cy = (bounds[b + 1] + bounds[b + 4]) / 2 - eye.y;
        const cz = (bounds[b + 2] + bounds[b + 5]) / 2 - eye.z;
        const centerDistance = Math.sqrt(cx * cx + cy * cy + cz * cz);
        const extentDistance = Math.max(nearest, .15 * centerDistance) * fov;
        rankDistance = Math.min(rankDistance, .7 * extentDistance);
        if (focus && s.preferNearbySurfaces && s.baseDistance > 0) {
          // Broad, nearby regions can fill part of either eye even when their
          // centers are far from the head ray. Give them more weight during
          // the stereo budget fit. Fade out for distant or thin boxes, where
          // the original foreground weight is a better estimate.
          const shortestExtent = Math.min(bounds[b + 3] - bounds[b], bounds[b + 4] - bounds[b + 1], bounds[b + 5] - bounds[b + 2]);
          const relativeExtent = shortestExtent * fov / s.baseDistance;
          const relativeNear = nearest * fov / s.baseDistance;
          const breadth = Math.max(0, Math.min(1, (relativeExtent - .20) / .22));
          const proximity = Math.max(0, Math.min(1, (1.55 - relativeNear) / .36));
          broadStereoRank = (.7 - .43 * breadth * proximity) * extentDistance;
        }
      }
      d[leaf] = rankDistance; // Keep pager priority independent of the stereo budget fit.
      if (focus) {
        // Concentrate competing stereo upgrades near the head ray. The budget
        // fit uses this rank only when the requested ranges do not all fit.
        rankDistance = Math.min(rankDistance, broadStereoRank);
        const weight = Math.exp(-.5 * focus.slopeSq / (XR_FOCUS_WIDTH * XR_FOCUS_WIDTH));
        rankDistance = Math.min(rankDistance, Math.max(focus.minDepth * fov, rankDistance * (1 - XR_FOCUS_STRENGTH * weight)));
      }
      // Surface evidence can order incoming files and fund bounded focal
      // exchanges. Retain the normal base fit across the rest of the image.
      if (live) d[leaf] *= live.rankScale[leaf];
      viewLogDistances[leaf] = (Math.log(Math.max(rankDistance, 1e-6)) - logBase - LOG_MIN) * BIN_SCALE;
    }
  }
  let priorities = logDistances;
  // When two visible regions compete for the last upgrades, small movements
  // can repeatedly swap their fine and coarse representations. Give a held
  // upgrade a modest distance advantage during the budget fit. The authored
  // distance bands and rear guard are still evaluated at their true distance.
  let heldLevels: Int8Array | undefined;
  const switchAt = (leaf: number, b: number) => {
    const held = heldLevels && heldLevels[leaf] >= 0 && heldLevels[leaf] <= chains.level[leaf * span + b - 1];
    return priorities[leaf] - (rangeMin + b - 1) * step - (held ? RETAIN_BINS : 0);
  };

  // The cut: switch points in bins below cutBin are taken, and in cutBin
  // those in sub-bins below cutSub
  let budget = s.splatBudget > 0 ? s.splatBudget : Infinity;
  if (s.coverage.mode === 'whole-scene-with-allowance' && budget < s.coverage.authoredBudget) {
    // Every leaf needs coarse coverage. At that floor, walking would otherwise
    // select exactly the same levels forever. Leave a small allowance for the
    // nearest upgrades, bounded by both the current workload and the preset.
    const nearAllowance = Math.floor(0.10 * Math.min(chains.coarsest, budget));
    budget = Math.max(budget, Math.min(s.coverage.authoredBudget, chains.coarsest + nearAllowance));
  }
  const limit = s.budgetMode === "limit";
  let { coarsest, finest } = chains;
  let requested = finest;
  if (limit && (coarsest < budget || canTrimCoverage)) {
    requested = 0;
    for (let leaf = 0; leaf < leaves; leaf += 1) {
      let b = span - 1;
      while (b > 0 && binOf(switchAt(leaf, b)) < UNIT_BIN) b -= 1;
      if (s.viewPriority || canTrimCoverage || live) finestAllowedBand[leaf] = b;
      requested += chains.count[leaf * span + b];
    }
  }
  let trimCoverage = false;
  // Valid stereo bounds are useful even before the tuner reaches its budget.
  // Count the real floor now, so a whole-scene floor cannot prevent the tuner
  // from ever reaching the lower budget at which it would otherwise trim.
  if (stereoPriority || (canTrimCoverage && requested > Math.max(budget, coarsest))) {
    if (omittedLeaves.length < leaves) omittedLeaves = new Uint8Array(leaves);
    let omittedCount = 0, omittedCoarse = 0, omittedFine = 0, omittedRequested = 0;
    for (let leaf = 0; leaf < leaves; leaf += 1) {
      const outside = stereoFocus ? omittedLeaves[leaf] !== 0
        : stereoPriority ? stereoPriority.outside(bounds, leaf * 6, headMargin)
          : behindHead(bounds, leaf * 6, eye, forward, headMargin);
      if (!stereoFocus) omittedLeaves[leaf] = Number(outside);
      if (!outside) continue;
      omittedCount += 1;
      const first = leaf * span;
      omittedCoarse += chains.count[first + span - 1];
      omittedFine += chains.count[first];
      omittedRequested += chains.count[first + (limit ? finestAllowedBand[leaf] : 0)];
    }
    // Both real eye frusta can prove an entire asset outside. The head-plane
    // estimate alone cannot. In either case the pager keeps coarse files warm.
    trimCoverage = omittedCount > 0 && (!!stereoPriority || omittedCount < leaves);
    if (trimCoverage) {
      coarsest -= omittedCoarse;
      finest -= omittedFine;
      requested -= omittedRequested;
    }
  }
  // The selector already preserves both eyes and a margin for head motion.
  // Report the coarse cost of those retained regions to the immersive tuner.
  if (stats) stats.guardedCoverageSplats = stereoPriority ? coarsest : undefined;
  if (stereoPriority && s.discountXrEntryRear) budget = guardedXrEntryBudget(budget, chains.coarsest, coarsest);
  let cutBin = UNIT_BIN;
  let cutSub = 0;
  let cappedByDistance = false;
  if (coarsest >= budget) {
    cutBin = -1;
  } else if (!limit && finest <= budget) {
    cutBin = BINS;
  } else if (requested > budget) {
    // Fit camera-weighted upgrades only within each leaf's original
    // distance limit. If everything eligible fits, keep all of it.
    if (s.viewPriority) priorities = viewLogDistances;
    // Measured priorities are renewed several times a second. A region keeps
    // the same modest advantage for the level it already shows.
    heldLevels = (s.viewPriority && penalty > 0) || live ? previous : undefined;
    cappedByDistance = !!s.viewPriority && limit;
    const stop = limit && !s.viewPriority ? UNIT_BIN : BINS;
    let total = coarsest;
    const accumulate = (bin: number) => {
      histogram.fill(0);
      for (let leaf = 0; leaf < leaves; leaf += 1) {
        if (trimCoverage && omittedLeaves[leaf]) continue;
        const finest = cappedByDistance ? finestAllowedBand[leaf] : 0;
        for (let b = finest + 1; b < span; b += 1) {
          const delta = chains.count[leaf * span + b - 1] - chains.count[leaf * span + b];
          if (delta === 0) {
            continue;
          }
          const x = switchAt(leaf, b);
          const at = binOf(x);
          if (bin < 0) {
            histogram[at] += delta;
          } else if (at === bin) {
            histogram[binOf((x - bin) * BINS)] += delta;
          }
        }
      }
    };
    accumulate(-1);
    cutBin = 0;
    while (cutBin < stop && total + histogram[cutBin] <= budget) {
      total += histogram[cutBin];
      cutBin += 1;
    }
    if (cutBin < stop) {
      accumulate(cutBin);
      while (cutSub < BINS && total + histogram[cutSub] <= budget) {
        total += histogram[cutSub];
        cutSub += 1;
      }
    }
  }

  // Each leaf steps finer while its next switch point is taken; switch
  // points rise as bands get finer, so the first one not taken ends it
  let total = 0;
  for (let leaf = 0; leaf < leaves; leaf += 1) {
    if (trimCoverage && omittedLeaves[leaf]) {
      out[leaf] = -1;
      continue;
    }
    const finest = cappedByDistance ? finestAllowedBand[leaf] : 0;
    let b = span - 1;
    if (cutBin >= BINS) {
      b = finest;
    } else if (cutBin >= 0) {
      while (b > finest) {
        const x = switchAt(leaf, b);
        const bin = binOf(x);
        if (bin > cutBin || (bin === cutBin && binOf((x - cutBin) * BINS) >= cutSub)) {
          break;
        }
        b -= 1;
      }
    }
    out[leaf] = chains.level[leaf * span + b];
    total += chains.count[leaf * span + b];
  }
  if (s.viewPriority && penalty > 0 && requested > budget && total < budget && coarsest < budget) {
    // One large upgrade can stop the fit with space for nearby detail. Allow
    // an affordable intermediate step when the range occupies the view.
    const spare = budget - total;
    const finestThreshold = UNIT_BIN + rangeMin * step;
    const finishes: {leaf: number; level: number; cost: number; score: number}[] = [];
    for (let leaf = 0; leaf < leaves; leaf++) {
      const first = leaf * span, selected = out[leaf];
      let level = chains.level[first];
      if (selected <= level || selected === chains.level[first + span - 1]) continue;
      const visible = (monoPriority && monoForeground[leaf] !== 0) || (stereoPriority && !stereoPriority.outside(bounds, leaf * 6, 0));
      if (visible) {
        // Find the nearest finer available band, including sparse level chains.
        for (let b = span - 2; b > 0; b--) {
          const next = chains.level[first + b];
          if (next < selected) { level = next; break; }
        }
      } else if (viewLogDistances[leaf] > finestThreshold) continue;
      if (cappedByDistance && chains.level[first + finestAllowedBand[leaf]] > level) continue;
      const cost = live
        ? chains.count[first+billedBand(level,rangeMin,span)] - chains.count[first+billedBand(selected,rangeMin,span)]
        : tree.count[leaf * tree.levels + level] - tree.count[leaf * tree.levels + selected];
      if (cost > 0 && cost <= spare) {
        // Projected area falls with squared distance. Among affordable
        // finishes, favor the greater on-screen benefit per added splat.
        const distance = heldLevels?.[leaf] === level ? d[leaf] / RETAIN_DISTANCE_FACTOR : d[leaf];
        finishes.push({leaf, level, cost, score: distance * distance * cost});
      }
    }
    finishes.sort((a, b) => a.score - b.score);
    for (const {leaf, level, cost} of finishes) {
      if (total + cost > budget) continue;
      out[leaf] = level;
      total += cost;
    }
  }
  // Desktop usually uses distance-based selection. Its real visibility
  // evidence can still pay for a focal upgrade under the same distance cap.
  return live && requested > budget && coarsest < budget
    ? finishVisibleSurfaces(chains, live.centerSupport, live.rankScale, out, previous,
      limit ? finestAllowedBand : undefined, budget, total, live.protectedDonors)
    : total;
}
