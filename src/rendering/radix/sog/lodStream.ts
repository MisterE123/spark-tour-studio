// SPDX-License-Identifier: MIT
// Copyright (c) 2026 WORLD LABS TECHNOLOGIES, INC.
// Adapted from https://github.com/sparkjsdev/radix/blob/d28c7d31790dff721c5868b1ded17ce95dbc88da/examples/sogs/lodStream.ts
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
// Streaming a SOG LoD scene into one SplatRenderer's collection. Files load
// on demand and are decoded on the GPU (gpuDecode.ts). Each leaf shows the
// finest resident level from its selected one to underfillLimit levels
// coarser, else the level it showed before, else the nearest resident one
// (coarser first), so a switch never leaves a hole. Loads go by tier, then
// coarsest level first, then nearest (after PlayCanvas's
// GSplatOctreeInstance): every leaf's coarsest level (so the whole scene
// shows at once), leaves showing nothing, the level a leaf should show
// (the selected one, or with underfill the coarsest in its window), then
// one level finer toward the selected one: the view fills coarse first and
// refines a level at a time. The collection has one object per resident file that leaves
// show, drawing a small table of those leaves' ranges (sh.ts rangeLookup:
// a binary search per splat, so a new selection uploads a few KB, where
// per-splat index lists would upload MBs), rebuilt only when they change;
// plus the environment, whole. One file lands per update. Files past the
// resident budget that nothing shows or wants are evicted, least recently
// used first, and freed once no live collection holds them (Resident).
import * as THREE from "three";
import type { WebGPURenderer } from "three/webgpu";
import { ArrayData, GpuArrays, SplatCollection, type AnySplatObject } from "../vendor/radix.module.js";
import { closePrepared, prepareSogGpu, uploadSogGpu, type PreparedSog } from "./gpuDecode.js";
import { availableLevel, fovScale, levelChains, selectLevels, type LodSettings, type SogLodTree } from "./lod.js";
import {StereoCoverage, XR_GUARD_ANGLE} from './stereo-coverage.js';
import {planStationaryExchange, type StationaryExchange} from './stationary-exchange.js';
import {StationaryFocus} from './stationary-focus.js';
import {prepareLiveDetail, sameDrawRanges, type DrawRanges, type LiveDetailPlan} from './live-detail';
import {readSourceBlocks, SOURCE_BLOCK_SIZE} from './source-block-bounds';
import type {GpuVisibilitySnapshot} from './gpu-visibility';
import { Resident } from "./resident.js";
import { MAX_RANGES, RANGES_BUNDLE, sogObject, type SogArrays, type SogSelection } from "./sh.js";
import { fetchBytes, urlSource, type SogSource } from "./sog.js";
import { isRetryable } from "../../../../shared/resilient-fetch.mjs";
import type { SurfaceProxySource } from '../surface-proxy.js';
import type { StationaryDetail } from '../desktop-detail';

const MAX_LOADS = 4;
// A detail file whose downloads failed through every retry (a link that keeps
// dropping) stays at its coarser level and is asked for again after this long.
const DETAIL_RETRY_MS = 20000;
const MIN_SELECT_MS = 100;
// In stereo the surface evidence behind a selection is renewed several times
// a second, and between renewals a moving head falls back to plain distance
// ranking. Regions near a level boundary then alternate between levels, which
// shows as flashing. A displayed region therefore changes level only after
// the selection has asked for that direction of change without interruption:
// briefly for finer detail, and for seconds before detail is taken away. A
// region that has only left the view costs little to keep, because splats
// outside the view are projected and sorted but not drawn, and a glance back
// then finds it as it was.
const REFINE_HOLD_MS = 150;
const OUTGROWN_PLAN_MS = 1500;
const COARSEN_HOLD_MS = 2000;
const MAX_POOLED = 64;
const MAX_STATIONARY_CHUNK_SPLATS = 196_608;
// Additional budget is earned one successful scheduling interval at a time.
// Only directly observed surfaces may use the larger allowance.
const peripheralAllowance = (budget: number) => Math.min(32_768, Math.floor(budget * .08));
const focusAllowance = (budget: number, cap = 196_608) => Math.min(cap, Math.floor(budget * .45));

// Load tiers, the higher first
const PREFETCH = 0;
const SWITCH = 1;
const VISIBLE = 2;
const BASE = 3;
export const TIERS = ["prefetch", "switch", "visible", "base"] as const;

interface LodFile {
  url: string;
  // -1: the environment
  level: number;
  state: "idle" | "metadata" | "waiting" | "preparing" | "ready" | "resident" | "failed";
  gpu?: SogArrays;
  resident?: Resident;
  splats: number;
  required: number;
  lastUsed: number;
  tint: THREE.Color;
  // The object drawing this file's shown ranges, and what it was made from
  key?: string;
  object?: AnySplatObject;
  liveBounds?: Float32Array;
  boundsRequested?: boolean;
  authoredRanges?: number;
  drawCuts?: (DrawRanges|undefined)[];
  // Not started again before this time (performance.now()): see DETAIL_RETRY_MS
  retryAt?: number;
}

interface FileJob {
  file: LodFile;
  controller: AbortController;
  stationary: boolean;
  source?: SogSource;
  bytes: number;
  prepared?: PreparedSog;
}

type Priority = [tier: number, level: number, distance: number];
const byPriority = (a: Priority, b: Priority) => b[0] - a[0] || b[1] - a[1] || a[2] - b[2];

export interface LodStats {
  guardedCoverageSplats?: number;
  selections: number;
  selected: number;
  shown: number;
  // Leaves showing each level
  shownLevels: number[];
  residentFiles: number;
  residentSplats: number;
  loading: number;
  loaded: number;
  evicted: number;
  failed: number;
  // CPU time to submit the last file's GPU decode (download excluded)
  decodeMs: number;
  // The last update's range tables: how many were made, the splats they
  // list and the ms building and uploading them
  lists: number;
  listSplats: number;
  listMs: number;
  stationaryDetailSplats: number;
  stationaryExchangeSplats: number;
  liveLevelZero?:number;
  liveCulled?:number;
  livePlans?:number;
  liveFrontLeaves?:number;
  // Files wanted and not resident, per tier (TIERS order)
  waiting: number[];
  // Detail files set aside for a while after every retry failed
  deferred?: number;
}

// A 45-degree view 1080 pixels tall, the screen PlayCanvas's distance rule
// was drawn up for, shows this many pixels per radian at its centre.
const REFERENCE_PIXELS_PER_RADIAN = 540 / Math.tan(Math.PI / 8);

// The distance scale of a headset view by its pixels. A level has to match
// the pixels a surface covers. The field of view alone says a headset's wide
// view needs far less detail than a desktop window, but each eye's image is
// large: at its centre a Quest 3 draws about 750 pixels per radian against
// the reference screen's 1300, a ratio of 1.75 where the field of view gives
// 2.67. The caller takes the smaller of the two scales, so a small eye image
// keeps the field-of-view rule and nothing loses detail to this.
function stereoPixelScale(cameras?: readonly THREE.Camera[]): number | undefined {
  if (cameras?.length !== 2) return undefined;
  const eye = cameras[0] as THREE.PerspectiveCamera & {viewport?: THREE.Vector4};
  const p = eye.projectionMatrix.elements, width = eye.viewport?.z, height = eye.viewport?.w;
  const perRadian = Math.sqrt(Math.abs(p[0] * p[5]) * (width ?? 0) * (height ?? 0)) / 2;
  return perRadian > 0 && Number.isFinite(perRadian) ? REFERENCE_PIXELS_PER_RADIAN / perRadian : undefined;
}

function outgrow(plan:LiveDetailPlan, chains:LiveDetailPlan['chains']):LiveDetailPlan {
  const outgrown:LiveDetailPlan={...plan,chains,ranges:new Map(),occlusionUsed:false,outsideSplats:0,occludedSplats:0,moving:undefined};
  outgrown.outgrown=outgrown;
  return outgrown;
}

export class SogLodStream {
  readonly tree: SogLodTree;
  readonly settings: LodSettings;
  readonly stats: LodStats;
  collection = SplatCollection.EMPTY;
  // While set, update() does nothing (checks read a steady state)
  paused = false;
  // While set, detail gives the line to something the visitor is waiting for:
  // downloads in progress are dropped and none start. The view keeps what it
  // has, and the files are asked for again on release.
  private loadsOnHold = false;
  private readonly renderer: WebGPURenderer;
  private readonly camera: THREE.Camera;
  private readonly matrixWorld: THREE.Matrix4;
  private readonly files: LodFile[];
  private readonly environment?: LodFile;
  private readonly desired: Int8Array;
  /** The selection's latest answer. `desired` follows it once a change has settled. */
  private readonly wanted: Int8Array;
  private readonly pendingDirection: Int8Array;
  private readonly pendingSince: Float64Array;
  private pendingLevels = 0;
  private livePlanAt = 0;
  private readonly held: Int8Array;
  private readonly settled: Int8Array;
  private readonly previousDesired: Int8Array;
  private readonly shown: Int8Array;
  private readonly baseShown: Int8Array;
  private readonly stationaryLevels = new Map<number, number>();
  private readonly stationaryFailures = new Set<LodFile>();
  private readonly stationaryFiles = new Set<LodFile>();
  private readonly distance: Float32Array;
  // Every leaf's coarsest level's file: loaded first, never evicted
  private readonly base = new Set<LodFile>();
  private residentBaseFiles = 0;
  private readonly onBaseResident?: (source: SurfaceProxySource) => void;
  private readonly pool: GpuArrays[] = [];
  // Waiting metadata and decoded images both occupy a slot. Only decoded
  // images reserve bytes. A job owns its signal through the last channel.
  private readonly jobs = new Map<LodFile, FileJob>();
  private demand = new Map<LodFile, Priority>();
  private schedulePending = true;
  // When the earliest detail file set aside after failed retries may start again
  private retryWake = Infinity;
  private degree: number;
  private selectedAt = -Infinity;
  private dirty = true;
  private changed = true;
  private uploadedAfterRender = false;
  private disposed = false;
  private readonly eye = new THREE.Vector3();
  private readonly forward = new THREE.Vector3();
  private readonly lastEye = new THREE.Vector3(Infinity, 0, 0);
  private readonly lastForward = new THREE.Vector3();
  private lastFovScale = NaN;
  private lastHeadMargin = 0;
  private readonly toObject = new THREE.Matrix4();
  private readonly stereoCoverage = new StereoCoverage();
  private readonly stationaryCoverage = new StereoCoverage();
  private readonly stationaryFocus = new StationaryFocus();
  private stationaryCredit = 0;
  private focusedLeaf = -1;
  private exchange?: StationaryExchange;
  private exchangeChecked = false;
  private readonly onError?: (error: Error) => void;
  private readonly unlinkAbort?: () => void;
  private pendingBytes = 0;
  private readonly maxPendingBytes: number;
  private readonly selection?: SogSelection;
  private livePlan?:LiveDetailPlan;
  private readyPlan?:LiveDetailPlan;
  private liveRevision=0;
  private liveGeneration=0;
  private liveScope?:object;
  private preparingLive=false;
  private readingBounds=false;
  private liveAttempt=-Infinity;
  private lastBoundsRead=-Infinity;
  private boundsPending=true;

  constructor({ renderer, tree, camera, matrixWorld, settings, degree, signal, onError, onBaseResident, selection, maxPendingBytes = 128 * 1024 * 1024 }: {
    renderer: WebGPURenderer;
    tree: SogLodTree;
    camera: THREE.Camera;
    matrixWorld: THREE.Matrix4;
    settings: LodSettings;
    degree: number;
    signal?: AbortSignal;
    onError?: (error: Error) => void;
    onBaseResident?: (source: SurfaceProxySource) => void;
    maxPendingBytes?: number;
    selection?: SogSelection;
  }) {
    this.renderer = renderer;
    this.tree = tree;
    this.camera = camera;
    this.matrixWorld = matrixWorld;
    this.settings = settings;
    this.degree = degree;
    this.onError = onError;
    this.onBaseResident = onBaseResident;
    this.maxPendingBytes = Math.max(16 * 1024 * 1024, maxPendingBytes);
    this.selection = selection;
    if (signal) {
      const canceled = () => this.dispose();
      signal.addEventListener('abort', canceled, {once: true});
      this.unlinkAbort = () => signal.removeEventListener('abort', canceled);
    }
    const file = (url: string, level: number): LodFile => ({ url, level, state: "idle", splats: 0, required: 0, lastUsed: 0, tint: new THREE.Color(1, 1, 1) });
    this.files = tree.files.map((url, i) => file(url, tree.fileLevel[i]));
    this.environment = tree.environment ? file(tree.environment, -1) : undefined;
    for (let at = 0; at < tree.file.length; at += 1) if (tree.file[at] >= 0) {
      const each = this.files[tree.file[at]];
      each.authoredRanges=(each.authoredRanges??0)+1;
      each.required = Math.max(each.required, tree.offset[at] + tree.count[at]);
    }
    this.desired = new Int8Array(tree.leaves).fill(-1);
    this.wanted = new Int8Array(tree.leaves).fill(-1);
    this.pendingDirection = new Int8Array(tree.leaves);
    this.pendingSince = new Float64Array(tree.leaves);
    this.held = new Int8Array(tree.leaves).fill(-1);
    this.settled = new Int8Array(tree.leaves).fill(-1);
    this.previousDesired = new Int8Array(tree.leaves);
    this.shown = new Int8Array(tree.leaves).fill(-1);
    this.baseShown = new Int8Array(tree.leaves).fill(-1);
    this.distance = new Float32Array(tree.leaves);
    for (let leaf = 0; leaf < tree.leaves; leaf += 1) {
      const f = tree.file[leaf * tree.levels + availableLevel(tree, leaf, tree.levels - 1)];
      this.base.add(this.files[f]);
    }
    this.stats = {
      selections: 0, selected: 0, shown: 0, shownLevels: new Array<number>(tree.levels).fill(0),
      residentFiles: 0, residentSplats: 0, loading: 0, loaded: 0, evicted: 0, failed: 0, decodeMs: 0, lists: 0, listSplats: 0, listMs: 0,
      waiting: TIERS.map(() => 0),
      stationaryDetailSplats: 0, stationaryExchangeSplats: 0,
    };
    this.applyTints();
    if (signal?.aborted) this.dispose();
  }

  // Settings changed (selection, tints): re-select at the next update
  invalidate() {
    this.dirty = true;
    this.applyTints();
  }

  setDegree(degree: number) {
    if (degree !== this.degree) {
      this.degree = degree;
      this.changed = true;
    }
  }

  get environmentObject(){return this.environment?.object;}
  get baseResidentCount() { return this.residentBaseFiles; }
  get baseReady() { return this.residentBaseFiles === this.base.size; }
  get baseFailed() {
    for (const file of this.base) if (file.state === 'failed') return true;
    return false;
  }
  retry() {
    for (const file of [...this.files, ...(this.environment ? [this.environment] : [])]) {
      if (file.state === 'failed') file.state = 'idle';
      file.retryAt = undefined;
    }
    this.retryWake = Infinity;
    this.stats.failed = 0;
    this.dirty = this.changed = true;
  }

  // Re-select if the camera moved, settings changed or a file landed, load
  // what is wanted and rebuild the objects that changed; whether the
  // collection is new
  update(now = performance.now(), headMargin = 0, cameras?: readonly THREE.Camera[], deferUpload = false, stationary?: StationaryDetail,
      live?:{feedback?:GpuVisibilitySnapshot;scope:object;worldMargin:number}): boolean {
    if (this.disposed || this.paused) {
      return false;
    }
    const s = this.settings;
    const liveChanged=this.updateLivePlan(now,cameras,live);
    const useProjection = s.coverage.mode === 'guarded-view' ? Number.isFinite(headMargin) : s.viewPriority && s.behindPenalty > 1 && cameras?.length === 1;
    this.stereoCoverage.update(useProjection ? cameras : undefined, this.matrixWorld);
    this.toObject.copy(this.matrixWorld).invert();
    this.eye.setFromMatrixPosition(this.camera.matrixWorld).applyMatrix4(this.toObject);
    this.camera.getWorldDirection(this.forward).transformDirection(this.toObject);
    // A view-centered budget must follow a turn before the old focus leaves
    // the screen. Respect any finer authored angle.
    const turnAngle = s.viewPriority && s.behindPenalty > 1 ? Math.min(s.updateAngle, 6) : s.updateAngle;
    const distance = this.eye.distanceTo(this.lastEye);
    const angle = THREE.MathUtils.radToDeg(this.forward.angleTo(this.lastForward));
    const moved = distance > s.updateDistance || angle > turnAngle;
    // A snap turn, head roll or teleport can cross an eye guard between adjacent
    // frames. Restore newly visible resident coverage on the next update.
    const crossedGuard = s.coverage.mode === 'guarded-view' && (angle >= XR_GUARD_ANGLE || headMargin > 0 && distance >= headMargin
      || headMargin === Infinity && this.lastHeadMargin !== Infinity
      || this.stereoCoverage.changed(XR_GUARD_ANGLE, headMargin));
    const perspective = this.camera as THREE.PerspectiveCamera;
    const fieldOfView = perspective.isPerspectiveCamera ? fovScale(perspective.fov, perspective.aspect) : 1;
    const fov = Math.min(fieldOfView, stereoPixelScale(cameras) ?? Infinity);
    const projectionChanged = Math.abs(fov - this.lastFovScale) > 1e-4;
    const changedView = moved || this.dirty || projectionChanged || headMargin !== this.lastHeadMargin
      || this.stereoCoverage.changed(turnAngle, s.updateDistance);
    if (!s.freeze && (liveChanged || crossedGuard || (changedView && now - this.selectedAt >= MIN_SELECT_MS))) {
      // Only carry fine-detail preferences across continuous motion. A new
      // viewpoint, lens or preset should choose its own detail, and so should
      // a wide turn where detail is ranked by the head's direction.
      // Without that ranking a turn in place, a snap turn included, leaves
      // every surface at the distance it had. What was in view keeps its
      // levels while the surfaces that came into view are measured.
      const inPlace = !this.dirty && !projectionChanged && distance < s.baseDistance * .25;
      const turned = angle >= XR_GUARD_ANGLE;
      const continuous = inPlace && (s.viewPriority ? !turned : cameras?.length === 2 && !!this.livePlan);
      if (continuous) this.previousDesired.set(this.desired);
      // A new scene, preset, lens or viewpoint shows its own selection at once.
      // A headset's levels always settle in place. A single view settles only
      // when nothing about the view changed and the selection ran again
      // because visibility was measured afresh: at a binding budget each
      // measurement ranks the regions at the margin a little differently,
      // and showing every answer made those regions flicker between two
      // levels while the camera stood still.
      const settle = inPlace && !(s.viewPriority && turned) && (cameras?.length === 2 || !changedView);
      this.selectedAt = now;
      this.dirty = false;
      this.lastEye.copy(this.eye);
      this.lastForward.copy(this.forward);
      this.lastFovScale = fov;
      this.lastHeadMargin = headMargin;
      this.stats.selected = selectLevels(this.tree, this.eye, this.forward, s, this.desired, this.distance, fov, headMargin,
        continuous ? this.previousDesired : undefined, this.stereoCoverage, this.stats, this.livePlan);
      this.settleLevels(now, settle ? this.previousShown() : undefined);
      this.stereoCoverage.remember();
      this.stats.selections += 1;
      if (this.exchange) {
        if (this.exchange.target.to < s.rangeMin || this.exchange.donors.some(d=>d.to>s.rangeMax)) this.endExchange();
      } else this.exchangeChecked=false;
      // An automatic-budget trial can leave the actual coverage unchanged.
      // Keep refinements whose underlying moving ranges still match.
      for (const [leaf, level] of this.stationaryLevels) {
        if (this.desired[leaf] === this.baseShown[leaf] && level >= s.rangeMin) continue;
        this.clearStationaryDetail();
        break;
      }
      this.changed = true;
    }
    if (!stationary?.exchangeOnly || s.freeze) this.endExchange();
    if (stationary?.exchangeOnly && !s.freeze) {
      this.clearStationaryDetail();
      if (stationary.advance && !this.exchangeChecked && this.baseReady && !this.dirty && !this.changed) {
        this.stationaryCoverage.update(cameras,this.matrixWorld);
        if (this.stationaryCoverage.active) this.planExchange();
      }
    } else if (!stationary || s.freeze || this.stats.stationaryDetailSplats >
      focusAllowance(Math.max(stationary.maxBudget, this.stats.selected), stationary.maxExtra)) {
      this.clearStationaryDetail();
    } else if (stationary.advance && this.baseReady && this.jobs.size === 0 && !this.dirty && !this.changed && !this.uploadedAfterRender) {
      this.stationaryCoverage.update(cameras, this.matrixWorld);
      this.addStationaryDetail(stationary);
    }
    if (this.pendingLevels && !this.changed && !s.freeze && this.settleLevels(now, this.desired)) this.changed = true;
    if (this.retryWake <= performance.now()) { this.retryWake = Infinity; this.schedulePending = true; }
    if (!this.changed && !this.schedulePending) return false;
    this.schedulePending = false;
    if (this.changed) this.demand = this.priorities();
    // Cancel superseded detail before uploading images for this view.
    for (const job of this.jobs.values()) {
      if (!this.demand.has(job.file)) this.cancelJob(job);
    }
    const landed = !deferUpload && this.landNext() === true;
    const uploaded = landed || this.uploadedAfterRender;
    const redraw = this.changed || uploaded;
    this.changed = false;
    this.uploadedAfterRender = false;
    if (uploaded && !this.exchange) this.exchangeChecked=false;
    if (redraw) {
      this.show(now);
      if (uploaded) this.demand = this.priorities();
    }
    this.schedule(now);
    if (redraw) this.evict(this.demand);
    return redraw;
  }

  /** Submit after the XR draw. Publish the new collection on the next update. */
  uploadAfterRender(): boolean {
    if (this.disposed || this.paused) return false;
    const landed = this.landNext();
    if (landed) this.uploadedAfterRender = true;
    return landed !== undefined;
  }

  // The levels on display before this selection overwrote `desired`.
  private previousShown() {
    this.settled.set(this.held);
    return this.settled;
  }

  /**
   * Bring `desired` toward the selection's answer. With `current` levels given,
   * a displayed region keeps its level until a change has been wanted long
   * enough; without them every answer is shown at once. Returns whether any
   * level changed from `current`.
   */
  private settleLevels(now:number, current:Int8Array|undefined) {
    const fresh = current !== this.desired;
    if (fresh) this.wanted.set(this.desired);
    let pending = 0, changed = false;
    for (let leaf = 0; leaf < this.tree.leaves; leaf += 1) {
      const want = this.wanted[leaf], shown = current ? current[leaf] : want;
      let level = want;
      if (!current || want === shown || want < 0 || shown < 0) this.pendingDirection[leaf] = 0;
      else {
        const direction = want < shown ? -1 : 1;
        if (this.pendingDirection[leaf] !== direction) { this.pendingDirection[leaf] = direction; this.pendingSince[leaf] = now; }
        if (now - this.pendingSince[leaf] >= (direction < 0 ? REFINE_HOLD_MS : COARSEN_HOLD_MS)) this.pendingDirection[leaf] = 0;
        else { level = shown; pending += 1; }
      }
      if (level !== shown) changed = true;
      this.held[leaf] = level;
      this.desired[leaf] = level;
    }
    this.pendingLevels = pending;
    return changed;
  }

  private updateLivePlan(now:number,cameras:readonly THREE.Camera[]|undefined,
      live:{feedback?:GpuVisibilitySnapshot;scope:object;worldMargin:number}|undefined) {
    const old=this.livePlan;
    if (live?.scope!==this.liveScope) {
      this.liveScope=live?.scope;
      this.liveGeneration++;
      this.preparingLive=false;
      this.livePlan=this.readyPlan=undefined;
    }
    if (!live || !cameras?.length || this.settings.freeze || !this.baseReady) {
      if (this.preparingLive || old || this.readyPlan) {
        this.liveGeneration++;this.preparingLive=false;this.livePlan=this.readyPlan=undefined;
      }
      return old!==undefined;
    }
    const margin=live.worldMargin;
    const min=Math.min(this.tree.levels-1,Math.max(0,this.settings.rangeMin));
    const span=Math.max(1,Math.min(this.tree.levels-1,this.settings.rangeMax)-min+1);
    const usable=(p:LiveDetailPlan|undefined)=>{
      if(!p || p.chains.rangeMin!==min || p.chains.span!==span)return undefined;
      if(!p.stamp.matches(cameras,this.matrixWorld,.23,9)){
        // A headset view outruns a plan several times a second. Until the
        // next plan lands, keep this one's measured priorities, which change
        // slowly, and draw every block, since its trimmed ranges were only
        // proven for the view it was made from.
        if(cameras.length!==2 || now-this.livePlanAt>=OUTGROWN_PLAN_MS || !p.stamp.matches(cameras,this.matrixWorld,1.5,45))return undefined;
        return p.outgrown??=outgrow(p,levelChains(this.tree,min,min+span-1));
      }
      // Head sway can invalidate opacity evidence well before it exhausts the
      // geometric guard. Immediately restore just the hidden blocks, retaining
      // coverage and surface priorities from the same prepared view.
      if(p.occlusionUsed && !p.feedback?.matches(cameras,live.scope,.012,.6))return p.moving;
      return p;
    };
    this.livePlan=usable(this.livePlan);
    if (this.readyPlan) {
      const ready=usable(this.readyPlan);
      if (ready) {
        this.livePlan=ready;
        this.livePlanAt=now;
        this.stats.livePlans=(this.stats.livePlans??0)+1;
      }
      this.readyPlan=undefined;
    }
    if (this.boundsPending && !this.readingBounds && now-this.lastBoundsRead>=80) {
      // Most visible files first. Each source generation is analyzed once.
      const file=this.files.find(f=>f.object && f.gpu && !f.boundsRequested)
        ?? this.files.find(f=>f.gpu && !f.boundsRequested);
      this.lastBoundsRead=now;
      if (file?.gpu && file.resident) {
        file.boundsRequested=true;
        if (Math.ceil(file.splats/SOURCE_BLOCK_SIZE)+(file.authoredRanges??0)<=MAX_RANGES) {
          const gpu=file.gpu,release=file.resident.hold();
          this.readingBounds=true;
          // Let the current frame submit its draw before optional compute.
          queueMicrotask(()=>void readSourceBlocks(this.renderer,gpu).then(bounds=>{
            if (bounds && !this.disposed && file.gpu===gpu) {file.liveBounds=bounds;this.liveRevision++;}
          }).catch(()=>{}).finally(()=>{release();this.readingBounds=false;}));
        }
      } else this.boundsPending=false;
    }
    const current=this.livePlan;
    const due=!current || current.revision!==this.liveRevision || current.feedback!==live.feedback
      || !current.stamp.matches(cameras,this.matrixWorld,.04,1.8);
    if (due && !this.preparingLive && (this.liveRevision || live.feedback) && now-this.liveAttempt>=85) {
      this.liveAttempt=now;this.preparingLive=true;
      const generation=this.liveGeneration;
      const canceled=()=>this.disposed || this.liveGeneration!==generation;
      const work=prepareLiveDetail(this.tree,min,min+span-1,this.files.map(f=>f.liveBounds),
        cameras,this.matrixWorld,margin,this.liveRevision,live.feedback,canceled,
        !!live.feedback?.matches(cameras,live.scope,.012,.6));
      void work.then(plan=>{if(!canceled())this.readyPlan=plan;})
        .catch(()=>{}).finally(()=>{if(!canceled())this.preparingLive=false;});
    }
    this.stats.liveFrontLeaves=this.livePlan?.frontLeaves??0;
    return this.livePlan!==old;
  }

  private endExchange() {
    if (this.exchange) this.changed = true;
    this.exchange=undefined;
    this.exchangeChecked=false;
  }

  private planExchange() {
    this.exchangeChecked=true;
    this.stationaryFocus.update(this.tree.bounds,this.shown,this.eye,this.camera,this.toObject,this.stationaryCoverage);
    this.exchange=planStationaryExchange(this.tree,this.shown,this.stationaryFocus,
      {min:Math.max(0,Math.floor(this.settings.rangeMin)),max:Math.min(this.tree.levels-1,Math.floor(this.settings.rangeMax))},
      (leaf,level)=>{
        const index=this.tree.file[leaf*this.tree.levels+level];
        if (index<0) return;
        const file=this.files[index], size=file.splats||file.required;
        if (file.state==='resident') return 'resident';
        if (file.state==='idle' && size<=MAX_STATIONARY_CHUNK_SPLATS &&
            size+this.stats.residentSplats<=this.settings.residentBudget) return 'loadable';
      });
    if(this.exchange)this.changed=true;
  }
  private clearStationaryDetail() {
    this.stationaryCredit = 0;
    this.focusedLeaf = -1;
    this.stationaryFailures.clear();
    if (!this.stationaryLevels.size) return;
    this.stationaryLevels.clear();
    this.changed = true;
  }

  private addStationaryDetail({maxBudget,stepSplats,maxExtra}: StationaryDetail) {
    const {tree, stats} = this;
    if ((!this.stationaryCoverage.mono && !this.stationaryCoverage.active) || !stats.shown) return;
    const baseCount = stats.shown - stats.stationaryDetailSplats;
    const budget = Math.max(maxBudget, stats.selected);
    const totalLimit = Math.min(focusAllowance(budget,maxExtra), Math.max(1024,Math.floor(baseCount*.45)));
    const outsideLimit = Math.min(peripheralAllowance(budget), Math.max(1024,Math.floor(baseCount*.1)));
    const stepLimit = Math.min(stepSplats, Math.max(256, Math.floor(baseCount * .05)));
    // Reserve a small stationary-only margin even when the moving selection
    // already fills its budget. The moving levels remain resident below.
    const remaining = totalLimit - stats.stationaryDetailSplats;
    if (remaining <= 0) return;
    // A detail level replaces a whole leaf range. Save unused grants so dense
    // center ranges can eventually fit without raising the overall draw limit.
    // Packed level-zero ranges can be much larger than one grant. Only a foreground
    // range may spend this much, after several successful GPU observations.
    const grantLimit = 65_536;
    this.stationaryCredit = Math.min(remaining, grantLimit, this.stationaryCredit + stepLimit);
    this.stationaryFocus.update(tree.bounds, this.shown, this.eye, this.camera, this.toObject, this.stationaryCoverage);
    const firstLevel = Math.max(0, Math.floor(this.settings.rangeMin));
    const candidates: { leaf: number; finer: number; extra: number; band: number; distance: number; file: LodFile }[] = [];
    for (let leaf = 0; leaf < tree.leaves; leaf++) {
      const current = this.shown[leaf], pending = this.stationaryLevels.get(leaf);
      if (current <= firstLevel || this.baseShown[leaf] !== this.desired[leaf] ||
        (pending !== undefined && pending !== current) || !this.stationaryCoverage.visibleInAnyEye(tree.bounds, leaf * 6)) continue;
      const base = leaf * tree.levels;
      let finer = current - 1;
      while (finer >= firstLevel && tree.file[base + finer] < 0) finer--;
      if (finer < firstLevel) continue;
      const index = base + finer, file = this.files[tree.file[index]];
      const extra = tree.count[index] - tree.count[base + current];
      const chunkSplats = file.splats || file.required;
      if (extra > remaining || extra > grantLimit || file.state === 'failed' ||
        this.stationaryFailures.has(file) ||
        (file.state !== 'resident' && (chunkSplats > MAX_STATIONARY_CHUNK_SPLATS ||
          stats.residentSplats + chunkSplats > this.settings.residentBudget))) continue;
      const b = leaf * 6, bounds = tree.bounds;
      const dx = Math.max(bounds[b] - this.eye.x, this.eye.x - bounds[b + 3], 0);
      const dy = Math.max(bounds[b + 1] - this.eye.y, this.eye.y - bounds[b + 4], 0);
      const dz = Math.max(bounds[b + 2] - this.eye.z, this.eye.z - bounds[b + 5], 0);
      const distance = dx*dx + dy*dy + dz*dz;
      const band = this.stationaryFocus.band(leaf);
      if (band === 3 && (extra > stepLimit || extra + stats.stationaryDetailSplats > outsideLimit)) continue;
      candidates.push({leaf, finer, extra:Math.max(0,extra), band, distance, file});
    }
    candidates.sort((a,b) => a.band-b.band ||
      Number(b.leaf===this.focusedLeaf)-Number(a.leaf===this.focusedLeaf) ||
      (a.band<3 ? this.stationaryFocus.distance(a.leaf)-this.stationaryFocus.distance(b.leaf) : 0) ||
      a.distance-b.distance || a.leaf-b.leaf);
    let admitted = 0, spent = 0;
    for (const item of candidates) {
      // Finish this part of the view before spending the remaining allowance
      // elsewhere. Do not reserve more than one new network request per grant.
      if (item.band !== candidates[0].band || admitted >= 12) break;
      if (spent + item.extra > this.stationaryCredit ||
          (item.band === 3 && spent + item.extra + stats.stationaryDetailSplats > outsideLimit)) break;
      this.stationaryLevels.set(item.leaf,item.finer);
      this.changed = true;
      spent += item.extra;
      admitted++;
      if (item.band < 3 && item.finer > firstLevel) {
        // Finish this surface before a batch of cheaper intermediate levels
        // can consume the space required for its last whole-range replacement.
        this.focusedLeaf = item.leaf;
        break;
      }
      if (item.leaf === this.focusedLeaf) this.focusedLeaf = -1;
      if (item.file.state !== 'resident') break;
    }
    this.stationaryCredit -= spent;
  }

  // What each file's object draws (checks): the file, its level, the
  // leaves whose ranges it draws, its range table and splats, the leaves'
  // levels, and which levels are resident
  inspect() {
    const objects = this.files.flatMap((file, f) => {
      const data = file.object?.data as { ranges?: GpuArrays } | undefined;
      const leaves = file.key?.split("|")[1]?.split(",").map(Number) ?? [];
      return file.object ? [{ file: f, level: file.level, leaves, ranges: data?.ranges, count: file.object.count, gpu: file.gpu! }] : [];
    });
    return { objects, shown: this.shown, desired: this.desired, resident: (leaf: number, level: number) => this.resident(leaf, level) };
  }

  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    this.readyPlan=this.livePlan=undefined;
    this.unlinkAbort?.();
    for (const file of [...this.files, ...(this.environment ? [this.environment] : [])]) {
      file.resident?.drop();
    }
    for (const job of this.jobs.values()) this.cancelJob(job);
    this.demand.clear();
    this.pool.forEach((list) => list.dispose());
    this.pool.length = 0;
    this.collection = SplatCollection.EMPTY;
  }

  // The level a leaf should show (it requests it): its selected level, or
  // with underfill the finest resident one in its window, else the
  // coarsest it has there
  private target(leaf: number): number {
    const want = this.desired[leaf];
    const underfill = Math.max(0, Math.floor(this.settings.underfillLimit));
    if (want < 0 || underfill === 0) {
      return want;
    }
    const last = Math.min(this.tree.levels - 1, want + underfill);
    for (let level = want; level <= last; level += 1) {
      if (this.resident(leaf, level)) {
        return level;
      }
    }
    for (let level = last; level > want; level -= 1) {
      if (this.tree.file[leaf * this.tree.levels + level] >= 0) {
        return level;
      }
    }
    return want;
  }

  // Start loads by tier, then coarsest level first, then nearest leaf (the
  // environment first of all); the files wanted
  private priorities(): Map<LodFile, Priority> {
    const { tree, distance } = this;
    const priority = new Map<LodFile, Priority>();
    if (this.environment) priority.set(this.environment, [BASE + 1, -1, 0]);
    const want = (file: LodFile, tier: number, d: number) => {
      const current = priority.get(file);
      // Every leaf sharing this file has the same file level.
      if (!current || tier > current[0] || (tier === current[0] && d < current[2])) {
        priority.set(file, [tier, file.level, d]);
      }
    };
    for (const file of this.base) {
      want(file, BASE, -1);
    }
    for (let leaf = 0; leaf < tree.leaves; leaf += 1) {
      const target = this.target(leaf);
      if (target < 0) {
        continue;
      }
      const base = leaf * tree.levels;
      if (!this.resident(leaf, target)) {
        want(this.files[tree.file[base + target]], this.baseShown[leaf] < 0 ? VISIBLE : SWITCH, distance[leaf]);
      }
      // One level finer toward the selected one
      for (let level = target - 1; level >= this.desired[leaf]; level -= 1) {
        if (tree.file[base + level] >= 0) {
          want(this.files[tree.file[base + level]], PREFETCH, distance[leaf]);
          break;
        }
      }
    }

    this.stationaryFiles.clear();
    for (const [leaf, level] of this.stationaryLevels) {
      const base = leaf * tree.levels;
      const file = this.files[tree.file[base + level]];
      if (!priority.has(file)) {
        want(file, PREFETCH, distance[leaf]);
        this.stationaryFiles.add(file);
      }
      // Keep the last painted range available while the next upgrade streams.
      const shown = this.shown[leaf];
      if (shown > level && shown < this.baseShown[leaf]) {
        const previous = this.files[tree.file[base + shown]];
        if (!priority.has(previous)) want(previous, PREFETCH, distance[leaf]);
      }
      // Retain the already-resident moving range even if no stationary draw
      // references it. A first moving frame must not need another download.
      const moving = this.baseShown[leaf];
      if (moving >= 0) {
        const movingFile = this.files[tree.file[base + moving]];
        if (!priority.has(movingFile)) want(movingFile, PREFETCH, distance[leaf]);
      }
    }
    if (this.exchange) {
      for (const change of [this.exchange.target,...this.exchange.donors]) {
        const base=change.leaf*tree.levels;
        for(const level of [change.to,change.from]){
          const file=this.files[tree.file[base+level]];
          if (!priority.has(file)){
            want(file,PREFETCH,distance[change.leaf]);
            if(change===this.exchange.target && level===change.to)this.stationaryFiles.add(file);
          }
        }
      }
    }    return priority;
  }

  private schedule(now: number) {
    this.stats.waiting.fill(0);
    const queue: [LodFile, Priority][] = [];
    for (const [file, rank] of this.demand) {
      file.lastUsed = now;
      if (file.level >= 0 && file.state !== 'resident') this.stats.waiting[rank[0]]++;
      if (file.state === 'waiting' || file.state === 'idle') queue.push([file, rank]);
    }
    queue.sort((a, b) => byPriority(a[1], b[1]));
    const starting = !this.yielding, clock = performance.now();
    for (const [file] of queue) {
      if (file.state === 'waiting') this.admit(this.jobs.get(file)!);
      else if (file.retryAt! > clock) this.retryWake = Math.min(this.retryWake, file.retryAt!);
      else if (starting && this.jobs.size < MAX_LOADS) this.start(file);
    }
  }

  // Held, and with the coarse scene complete: before that there is nothing to show.
  private get yielding() { return this.loadsOnHold && this.baseReady; }

  /** Hold or release detail downloads; see `loadsOnHold`. */
  holdLoads(hold: boolean) {
    if (hold === this.loadsOnHold) return;
    this.loadsOnHold = hold;
    if (this.yielding) for (const job of this.jobs.values()) this.cancelJob(job);
    this.schedulePending = true;
  }

  get loadsHeld() { return this.loadsOnHold; }

  private start(file: LodFile) {
    const job: FileJob = {file, controller: new AbortController(), stationary:this.stationaryFiles.has(file), bytes: 0};
    this.jobs.set(file, job);
    this.stats.loading = this.jobs.size;
    file.state = 'metadata';
    void this.readMetadata(job);
  }

  private async readMetadata(job: FileJob) {
    const {file, controller: {signal}} = job;
    try {
      const bytes = await fetchBytes(file.url, undefined, 'loading metadata', signal);
      signal.throwIfAborted();
      const source = urlSource(file.url, JSON.parse(new TextDecoder().decode(bytes)), undefined, signal);
      if (source.meta.count < file.required) throw new Error("SOG LoD ranges exceed their source file's splat count.");
      file.splats = source.meta.count;
      if (source.meta.count > MAX_STATIONARY_CHUNK_SPLATS || this.stats.residentSplats + source.meta.count > this.settings.residentBudget) {
        const blocked = [...this.stationaryLevels].filter(([leaf, level]) => this.files[this.tree.file[leaf * this.tree.levels + level]] === file);
        if (this.exchange && this.stationaryFiles.has(file)) {
          this.exchange=undefined;
          this.changed=true;
          this.endJob(job,'idle');
          return;
        }
        if (blocked.length) {
          for (const [leaf] of blocked) this.discardPendingUpgrade(leaf);
          this.changed = true;
          const priorities = this.priorities();
          if (!priorities.has(file)) { this.endJob(job, 'idle'); return; }
        }
      }
      if (this.imageBytes(source) > this.maxPendingBytes) throw new Error("This SOG LoD chunk is too large to prepare safely. Re-export with smaller LoD chunks.");
      job.source = source;
      file.state = 'waiting';
      this.schedulePending = true;
    } catch (error) { this.failJob(job, error); }
  }

  private imageBytes(source: SogSource) {
    return source.meta.count * (source.meta.shN ? 28 : 24);
  }

  private admit(job: FileJob) {
    const source = job.source!;
    const bytes = this.imageBytes(source);
    if (this.pendingBytes + bytes > this.maxPendingBytes) return;
    job.bytes = bytes;
    this.pendingBytes += bytes;
    job.file.state = 'preparing';
    void this.prepare(job, source);
  }

  private async prepare(job: FileJob, source: SogSource) {
    try {
      job.prepared = await prepareSogGpu(source);
      job.controller.signal.throwIfAborted();
      job.file.state = 'ready';
      this.schedulePending = true;
    } catch (error) { this.failJob(job, error); }
  }

  private cancelJob(job: FileJob) {
    if (job.controller.signal.aborted) return;
    job.controller.abort();
    // An asynchronous decoder still owns its memory until it acknowledges
    // cancellation. Never free that reservation for a second decode early.
    if (job.file.state === 'waiting' || job.file.state === 'ready') this.endJob(job, 'idle');
  }

  private endJob(job: FileJob, state: LodFile['state']) {
    if (job.prepared) closePrepared(job.prepared);
    this.pendingBytes -= job.bytes;
    this.jobs.delete(job.file);
    job.file.state = state;
    this.stats.loading = this.jobs.size;
    this.schedulePending = true;
  }

  private failJob(job: FileJob, error: unknown) {
    const canceled = job.controller.signal.aborted;
    // Downloads are retried before they fail (fetchBytes): a retryable error
    // here means every attempt failed, a link that keeps dropping.
    const transient = !canceled && isRetryable(error);
    if (!canceled && job.stationary && this.stationaryFiles.has(job.file)) {
      // Optional detail must never fail the current tour. If normal streaming
      // later requests this file, it can retry and report a genuine error.
      // The still view does not ask for it again until the viewer moves; after
      // a link failure, nothing asks for it for a while.
      this.exchange=undefined;
      this.stationaryFailures.add(job.file);
      if (transient) this.deferFile(job.file);
      for (const [leaf, level] of this.stationaryLevels) {
        if (this.files[this.tree.file[leaf * this.tree.levels + level]] === job.file) this.discardPendingUpgrade(leaf);
      }
      this.changed = true;
      this.endJob(job, 'idle');
      return;
    }
    if (transient && !this.base.has(job.file)) {
      // Detail whose downloads failed through every retry: the link, not the
      // file. The leaf keeps its coarser level and the file is tried again later.
      this.deferFile(job.file);
      this.endJob(job, 'idle');
      return;
    }
    this.endJob(job, canceled ? 'idle' : 'failed');
    if (canceled) return;
    this.stats.failed++;
    this.onError?.(new Error(`SOG LoD: ${job.file.url}: ${error instanceof Error ? error.message : String(error)}`, {cause: error}));
  }

  /** Not started again for DETAIL_RETRY_MS. */
  private deferFile(file: LodFile) {
    file.retryAt = performance.now() + DETAIL_RETRY_MS;
    this.retryWake = Math.min(this.retryWake, file.retryAt);
    this.stats.deferred = (this.stats.deferred ?? 0) + 1;
  }

  private discardPendingUpgrade(leaf:number) {
    const shown = this.shown[leaf];
    if (shown >= 0 && shown < this.baseShown[leaf]) this.stationaryLevels.set(leaf, shown);
    else this.stationaryLevels.delete(leaf);
  }

  // Land at most one file per frame, preferring current visible demand.
  private landNext(): boolean | undefined {
    let next: FileJob | undefined;
    for (const job of this.jobs.values()) {
      if (job.file.state !== 'ready' || !this.demand.has(job.file)) continue;
      if (!next || byPriority(this.demand.get(job.file)!, this.demand.get(next.file)!) < 0) next = job;
    }
    if (!next) return undefined;
    const file = next.file, prepared = next.prepared!;
    next.prepared = undefined; // uploadSogGpu owns and closes these images.
    const start = performance.now();
    let gpu: SogArrays;
    try { gpu = uploadSogGpu(this.renderer, prepared); }
    catch (error) { this.failJob(next, error); return false; }
    this.stats.decodeMs = performance.now() - start;
    file.gpu = gpu;
    this.boundsPending=true;
    file.splats = gpu.arrays.count;
    const resident = file.resident = new Resident(() => {
      gpu.arrays.dispose();
      gpu.palette?.dispose();
    });
    this.endJob(next, 'resident');
    // Arrived after all (normal streaming asked again): no longer a failed refinement.
    this.stationaryFailures.delete(file);
    file.retryAt = undefined;
    if (this.base.has(file)) {
      this.residentBaseFiles++;
      this.onBaseResident?.({ key: file.url, arrays: gpu.arrays, retain: () => resident.hold() });
    }
    this.stats.loaded++;
    return true;
  }

  private returnTable(table: GpuArrays) {
    if (this.disposed || this.pool.length >= MAX_POOLED) {
      table.dispose();
    } else {
      this.pool.push(table);
    }
  }

  private resident(leaf: number, level: number) {
    const f = level >= 0 && level < this.tree.levels ? this.tree.file[leaf * this.tree.levels + level] : -1;
    return f >= 0 && this.files[f].state === "resident";
  }

  // The shown level of every leaf, then one object per file shown
  private show(now: number) {
    const { tree, desired, shown, baseShown, stats } = this;
    const ranges = new Map<number, number[]>();
    stats.shownLevels.fill(0);
    stats.shown = 0;
    stats.liveLevelZero=0;
    stats.liveCulled=0;
    stats.stationaryDetailSplats = 0;
    stats.stationaryExchangeSplats = 0;
    // Resolve all ordinary moving levels first. A paid upgrade and its
    // donors become visible in the same draw, only after all are resident.
    for (let leaf = 0; leaf < tree.leaves; leaf++) {
      const want = desired[leaf], target = this.target(leaf);
      let level = -1;
      if (want >= 0) {
        if (this.resident(leaf,target)) level=target;
        else if(this.resident(leaf,baseShown[leaf])) level=baseShown[leaf];
        else for(let step=1;step<tree.levels && level<0;step++)
          level=this.resident(leaf,want+step)?want+step:this.resident(leaf,want-step)?want-step:-1;
      }
      baseShown[leaf]=level;
    }
    const exchange=this.exchange;
    let exchangeLevels:Map<number,number>|undefined;
    if(exchange){
      const changes=[exchange.target,...exchange.donors];
      if(changes.some(c=>baseShown[c.leaf]!==c.from)) this.endExchange();
      else if(changes.every(c=>this.resident(c.leaf,c.to))) {
        exchangeLevels=new Map(changes.map(c=>[c.leaf,c.to]));
        const {leaf,from,to}=exchange.target, base=leaf*tree.levels;
        stats.stationaryExchangeSplats=tree.count[base+to]-tree.count[base+from];
      }
    }
    for (let leaf=0;leaf<tree.leaves;leaf++){
      let level=exchangeLevels?.get(leaf)??baseShown[leaf];
      const finer = this.stationaryLevels.get(leaf);
      if (level >= 0 && finer !== undefined && finer < level) {
        const painted = this.resident(leaf, finer) ? finer : shown[leaf];
        if (painted >= finer && painted < level && this.resident(leaf, painted)) {
          const finerAt=leaf*tree.levels+painted, movingAt=leaf*tree.levels+level;
          stats.stationaryDetailSplats += Math.max(0,(this.livePlan?.ranges.get(finerAt)?.count??tree.count[finerAt])
            -(this.livePlan?.ranges.get(movingAt)?.count??tree.count[movingAt]));
          level = painted;
        }
      }
      shown[leaf] = level;
      if (level >= 0) {
        const at = leaf * tree.levels + level;
        const count=this.livePlan?.ranges.get(at)?.count??tree.count[at];
        if (count) {
          const list = ranges.get(tree.file[at]) ?? [];
          list.push(leaf);
          ranges.set(tree.file[at], list);
        }
        if(level===0)stats.liveLevelZero+=count;
        stats.liveCulled+=tree.count[at]-count;
        stats.shownLevels[level] += 1;
        stats.shown += count;
      }
    }

    stats.lists = stats.listSplats = stats.listMs = 0;
    const objects: AnySplatObject[] = [];
    const env = this.environment;
    if (env?.state === "resident") {
      objects.push(this.objectOf(env, `env|${this.degree}`, undefined));
    }
    this.files.forEach((file, f) => {
      const leaves = ranges.get(f);
      if (!leaves) {
        file.key = file.object = undefined;
        file.drawCuts=undefined;
        return;
      }
      file.lastUsed = now;
      objects.push(this.objectOf(file, `${this.degree}|${leaves.join(",")}`, leaves));
    });
    this.collection = objects.length > 0 ? new SplatCollection(objects) : SplatCollection.EMPTY;
  }

  // The file's object for `key`, made anew when the key changed
  private objectOf(file: LodFile, key: string, leaves: number[] | undefined): AnySplatObject {
    const cuts=leaves && this.livePlan ? leaves.map(l=>this.livePlan!.ranges.get(l*this.tree.levels+file.level)) : undefined;
    const drawCuts=cuts?.some(Boolean)?cuts:undefined;
    if (file.key === key && file.object && sameDrawRanges(file.drawCuts,drawCuts)) {
      file.drawCuts=drawCuts;
      return file.object;
    }
    const gpu = file.gpu!;
    const release = file.resident!.hold();
    let ranges: GpuArrays | undefined;
    let count = gpu.arrays.count;
    if (leaves) {
      const start = performance.now();
      const table = this.rangesOf(leaves, file.level);
      count = table.meta.count as number;
      ranges = this.pool.pop() ?? new GpuArrays({ renderer: this.renderer, bundles: { ranges: RANGES_BUNDLE } });
      ranges.upload(table);
      this.stats.lists += 1;
      this.stats.listSplats += count;
      this.stats.listMs += performance.now() - start;
    }
    const pooled = ranges;
    file.key = key;
    file.drawCuts=drawCuts;
    file.object = sogObject(gpu, {
      degree: this.degree, matrixWorld: this.matrixWorld, ranges, count, tint: file.tint,
      selection: this.selection, model: this.tree.model ?? gpu.model,
      release: () => {
        if (pooled) {
          this.returnTable(pooled);
        }
        release();
      },
    });
    return file.object;
  }

  // The ranges of `leaves` at `level` (all in one file) as a RANGES_BUNDLE
  // table: sorted by offset, touching ranges merged; meta.count the splats
  private rangesOf(leaves: number[], level: number): ArrayData {
    const { tree } = this;
    const spans = leaves.map((leaf) => leaf * tree.levels + level).sort((a, b) => tree.offset[a] - tree.offset[b]);
    const rows: number[] = [];
    let total = 0;
    let end = -1;
    const add=(offset:number,length:number)=>{
      if (offset !== end) {
        rows.push(total, offset);
      }
      total += length;
      end = offset + length;
    };
    for (const at of spans) {
      const cut=this.livePlan?.ranges.get(at);
      if (!cut) add(tree.offset[at],tree.count[at]);
      else for(let i=0;i<cut.spans.length;i+=2)add(cut.spans[i],cut.spans[i+1]);
    }
    if (rows.length / 2 > MAX_RANGES) {
      throw new Error(`SOG LoD: ${rows.length / 2} ranges in one file (at most ${MAX_RANGES})`);
    }
    const table = new ArrayData({ count: rows.length / 2, meta: { count: total } }).addBundle("ranges", RANGES_BUNDLE);
    table.bundles.ranges.channels.range.data.set(rows);
    return table;
  }

  // Past the resident budget, drop files nothing shows or wants, least
  // recently used first
  private evict(wanted: ReadonlyMap<LodFile, Priority>) {
    const all = [...this.files, ...(this.environment ? [this.environment] : [])];
    let splats = all.reduce((sum, file) => sum + (file.state === "resident" ? file.splats : 0), 0);
    const candidates = this.files
      .filter(file => file.state === "resident" && !file.object && !wanted.has(file))
      .sort((a, b) => a.lastUsed - b.lastUsed);
    for (const file of candidates) {
      if (splats <= this.settings.residentBudget) {
        break;
      }
      splats -= file.splats;
      file.state = "idle";
      file.gpu = undefined;
      if(file.liveBounds)this.liveRevision++;
      file.liveBounds=undefined;file.boundsRequested=false;
      file.resident!.drop();
      file.resident = undefined;
      this.stats.evicted += 1;
    }
    this.stats.residentSplats = splats;
    this.stats.residentFiles = all.filter((file) => file.state === "resident").length;
  }

  private applyTints() {
    const levels = this.tree.levels;
    for (const file of this.files) {
      if (this.settings.colorLevels && file.level >= 0) {
        file.tint.setHSL((file.level / Math.max(1, levels)) * 0.8, 0.9, 0.6);
      } else {
        file.tint.setRGB(1, 1, 1);
      }
    }
  }
}
