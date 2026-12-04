// SPDX-License-Identifier: MIT
// Copyright (c) 2026 WORLD LABS TECHNOLOGIES, INC.
// Adapted from https://github.com/sparkjsdev/radix/blob/d28c7d31790dff721c5868b1ded17ce95dbc88da/examples/sogs/sh.ts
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
// Drawing SOG splats with their spherical harmonics: each splat's label
// (bundle shLabel, beside the splats) picks an entry of the file's palette
// (an ext ShPalette's table), through Radix's built-in SH
// (SplatGenerator.fromSplats with a palette; the color is seen from each
// view's origin in the object's space). One generator per (layout, codec,
// degree, remap) serves every object of that kind; an object's degree is
// objectParams.maxShDegree, so changing it compiles nothing. bind() points it
// at an object's arrays, ranges, palette and tint before the object's
// dispatch.
import * as THREE from "three";
import {
  GpuArrayReader, Sh, SplatGenerator, TSL, defineBundle,
  type AnySplatObject, type GpuArrays, type ShCodecName, type ShDegree, type SplatLayout, type StoredSplats, type TslNode,
} from "../vendor/radix.module.js";
import type { SogModel } from "./sog.js";

const { If, Loop, uint, uniform, texture, ivec2, mat4, vec4, vec3, bool, max, abs, mix, select } = TSL;

// An object drawing ranges of a file's splats: one row per range, x the
// object's first index in it (rows in increasing x, the first 0), y the
// range's first stored splat
export const RANGES_BUNDLE = defineBundle({ range: "uint32x2" });
// Ranges a table may hold: 2^RANGE_STEPS
const RANGE_STEPS = 12;
export const MAX_RANGES = 1 << RANGE_STEPS;

// The stored splat of object index `index`: a binary search for the last
// range starting at or before it (a reader of RANGES_BUNDLE)
export function rangeLookup(ranges: GpuArrayReader, index: TslNode): TslNode {
  const base = uint(0).toVar();
  const n = ranges.count.toVar();
  Loop(RANGE_STEPS, () => {
    If(n.greaterThan(uint(1)), () => {
      const half = n.shiftRight(uint(1)).toVar();
      If(ranges.fetch("range", base.add(half)).x.lessThanEqual(index), () => {
        base.addAssign(half);
      });
      n.subAssign(half);
    });
  });
  const range = ranges.load("range", base).toVar();
  return range.y.add(index.sub(range.x));
}

// What a SOG generator binds per object
export interface SogData {
  // Splats, with bundle shLabel when the file has SH
  splats: GpuArrays;
  // Remap "ranges": the ranges of stored splats this object draws
  ranges?: GpuArrays;
  // The SH palette (an ShPalette's table on the GPU)
  palette?: GpuArrays;
  // Color multiplier, read at every bind (default white)
  tint?: THREE.Color;
  selection?: SogSelection;
}

export interface SogSelection {texture: THREE.DataTexture; count: number; retain?: () => () => void}
const emptySelection = new THREE.DataTexture(new Float32Array(20 * 128), 5, 128, THREE.RGBAFormat, THREE.FloatType);
emptySelection.needsUpdate = true;

const WHITE = new THREE.Color(1, 1, 1);

function makeGenerator(layout: SplatLayout, sh: { codec: ShCodecName; degree: ShDegree } | undefined, remap: boolean): SplatGenerator<SogData> {
  const ranges = remap ? new GpuArrayReader(RANGES_BUNDLE) : undefined;
  const base = SplatGenerator.fromSplats({
    layout, remap: ranges ? (i) => rangeLookup(ranges, i) : undefined, sh: sh && { ...sh, palette: true },
  });
  const tint = uniform(new THREE.Color(1, 1, 1));
  const selection = texture(emptySelection);
  const selectionCount = uniform(0, 'int');
  const tinted = (splat: TslNode) => {
    const out = splat.toVar();
    out.get("rgb").assign(out.get("rgb").mul(tint));
    const inAdd = bool(false).toVar();
    const inRemove = bool(false).toVar();
    Loop({start: 0, end: selectionCount, type: 'int'}, ({i}: {i: TslNode}) => {
      const inverse = mat4(...[0, 1, 2, 3].map(x => selection.load(ivec2(x, i))));
      const point = inverse.mul(vec4(splat.get('center'), 1)).xyz.toVar();
      const flags = selection.load(ivec2(4, i));
      const inside = select(flags.x.greaterThan(0.5), point.dot(point).lessThanEqual(1.0000001), max(max(abs(point.x), abs(point.y)), abs(point.z)).lessThanEqual(0.5000001));
      const add = flags.y.greaterThan(0.5);
      If(inside.and(add), () => inAdd.assign(true));
      If(inside.and(add.not()), () => inRemove.assign(true));
    });
    If(selectionCount.greaterThan(0).and(inAdd.not().or(inRemove)), () => {
      const rgb = out.get('rgb');
      const luma = rgb.dot(vec3(0.2126, 0.7152, 0.0722));
      rgb.assign(mix(vec3(luma), rgb, 0.2).mul(0.5).add(vec3(0.015, 0.03, 0.05)));
    });
    return out;
  };
  return {
    generateSplat: (index, context) => tinted(base.generateSplat!(index, context)),
    generateCovSplat: (index, context) => tinted(base.generateCovSplat!(index, context)),
    bind(data, context) {
      const stored: StoredSplats = { splats: data.splats, shPalette: data.palette };
      base.bind!(stored, context);
      ranges?.bind(data.ranges, "ranges");
      tint.value.copy(data.tint ?? WHITE);
      selection.value = data.selection?.texture ?? emptySelection;
      selectionCount.value = data.selection?.count ?? 0;
    },
  };
}

const generators = new Map<string, SplatGenerator<SogData>>();

// The shared generator of objects of `layout`, with a palette of `sh`
// (none: base colors), whole or through a table of ranges
export function sogGenerator({ layout = "extSplats", sh, remap = false }: { layout?: SplatLayout; sh?: { codec: ShCodecName; degree: ShDegree }; remap?: boolean } = {}) {
  const key = `${layout}|${sh ? `${sh.codec}|${sh.degree}` : ""}|${remap}`;
  if (!generators.has(key)) {
    generators.set(key, makeGenerator(layout, sh, remap));
  }
  return generators.get(key)!;
}

// A SOG file on the GPU
export interface SogArrays {
  arrays: GpuArrays;
  // An ShPalette's table on the GPU (bundle shPalette)
  palette?: GpuArrays;
  degree: number;
  layout: SplatLayout;
  // How the file's scene was trained (a streamed scene's manifest may say
  // otherwise for all its files)
  model?: SogModel;
}

// The screen-space filter a scene was trained with, which its drawing must
// repeat (PlayCanvas engine 2.24 gsplatCorner; specs/sog-format.md): a
// projected splat's 2D covariance gains 0.3 px² on its diagonal with its
// opacity unchanged, as standard 3DGS training does (also for 2DGS surfels,
// drawn as flat gaussians as PlayCanvas does by default), or, for a scene
// trained with Mip-Splatting's 2D filter ("antialiased"), 0.1 px² with its
// opacity scaled by sqrt(det Σ / det(Σ + filter)) so that it keeps the
// unfiltered splat's mass. Radix adds preBlurAmount unscaled and blurAmount
// with that scale.
export function screenFilter(model: SogModel | undefined): { preBlurAmount: number; blurAmount: number } {
  return model === "antialiased" ? { preBlurAmount: 0, blurAmount: 0.1 } : { preBlurAmount: 0.3, blurAmount: 0 };
}

// The codec and degree of a file's palette
export function paletteOf(file: SogArrays): { codec: ShCodecName; degree: ShDegree } | undefined {
  const meta = file.palette?.bundle("shPalette").meta;
  return meta && { codec: Sh.codec(meta.codec as string).name, degree: meta.degree as ShDegree };
}

// A splat object drawing `file` (all of it, or the `count` splats of a
// RANGES_BUNDLE table `ranges`) through SH degree min(degree, the file's),
// placed by `matrixWorld`
export function sogObject(file: SogArrays, { degree = 3, matrixWorld, ranges, count, tint, release, selection, model = file.model }: {
  degree?: number;
  model?: SogModel;
  matrixWorld?: THREE.Matrix4;
  ranges?: GpuArrays;
  count?: number;
  tint?: THREE.Color;
  release?: () => void;
  selection?: SogSelection;
} = {}): AnySplatObject {
  const sh = paletteOf(file);
  const data: SogData = { splats: file.arrays, ranges, palette: file.palette, tint, selection };
  const releaseSelection = selection?.retain?.();
  return {
    generator: sogGenerator({ layout: file.layout, sh, remap: ranges !== undefined }),
    data,
    count: count ?? file.arrays.count,
    matrixWorld,
    params: { maxShDegree: Math.min(degree, sh?.degree ?? 0), ...screenFilter(model) },
    release: releaseSelection ? () => { release?.(); releaseSelection(); } : release,
  };
}
