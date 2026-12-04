// SPDX-License-Identifier: MIT
// Copyright (c) 2026 WORLD LABS TECHNOLOGIES, INC.
// Adapted from https://github.com/sparkjsdev/radix/blob/d28c7d31790dff721c5868b1ded17ce95dbc88da/examples/sogs/gpuDecode.ts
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
// SOG decoding on the GPU, for files streamed while drawing (LoD chunks):
// each WebP becomes an ImageBitmap (decoded off the main thread) and a
// texture, and one GpuArrayWriter pass (a fragment pass, both backends)
// reads splat i's texel (i % width, i / width) of every image and stores
// it as an ext splat (GpuSplats.storeExt) with its palette label, as
// sog.ts decodes on the CPU. Per-byte values (scales, colors, alpha,
// quaternion components) come from a 256-row table built from the meta,
// so v1 ranges and v2/v3 codebooks take one shader; v3's exponential-map
// rotation and third label byte take a variant of it. One more writer pass turns
// the centroid image into an ext palette (ShPalette layout), each byte looked
// up in the same table. prepareSogGpu does the asynchronous half
// (downloads, image decodes), uploadSogGpu the synchronous one (textures,
// the passes), so a stream can land one file per frame.
import * as THREE from "three";
import type { WebGPURenderer } from "three/webgpu";
import {
  ArrayData, GpuArrayReader, GpuArrayWriter, GpuArrays, GpuEncoding, GpuShPalette, GpuSplats, ShPalette, Splats, TSL, defineBundle,
  type Schema, type ShDegree, type TslNode,
} from "../vendor/radix.module.js";
import type { SogArrays } from "./sh.js";
import { SH_COEFFICIENTS, labelBundle, colorTables, drawnAlphaTable, paletteShape, quatTable, scaleTables, shTable, type Progress, type SogMeta, type SogSource } from "./sog.js";
import { decodeBitmap, type Pixels } from "./webp.js";

const { abs, cos, exp, int, ivec2, length, max, mix, normalize, select, sign, sin, sqrt, texture, uint, uniform, uvec4, vec3, vec4 } = TSL;

// Per byte b: scale (x, y, z: exp of the log scale; w: alpha), color (x, y, z:
// rgb; w: a quaternion component, v1/v2 (b / 255 - 0.5) sqrt 2, v3
// (b - 128) / 127), sh (an SH value)
const TABLES = defineBundle({ scale: "float32x4", color: "float32x4", sh: "float32" });

const IMAGES = ["meansL", "meansU", "quats", "scales", "sh0", "labels"] as const;
type ImageName = (typeof IMAGES)[number];

function imageTexture(image: ImageBitmap | Pixels) {
  const texture = image instanceof ImageBitmap ? new THREE.Texture(image) : new THREE.DataTexture(image.rgba, image.width, image.height);
  texture.flipY = false;
  texture.premultiplyAlpha = false;
  texture.colorSpace = THREE.NoColorSpace;
  texture.minFilter = texture.magFilter = THREE.NearestFilter;
  texture.generateMipmaps = false;
  texture.needsUpdate = true;
  return texture;
}

const placeholder = imageTexture({ rgba: new Uint8Array(4), width: 1, height: 1 });

function releaseDecoderBindings(renderer: WebGPURenderer) {
  const backend = renderer.backend as unknown as {
    isWebGLBackend?: boolean;
    gl: WebGL2RenderingContext;
    state: { maxTextures: number; activeTexture(slot: number): void; bindTexture(target: number, texture: null, slot: number): void };
  };
  if (!backend.isWebGLBackend) return;
  const { gl, state } = backend;
  const active = gl.getParameter(gl.ACTIVE_TEXTURE) as number;
  // Clear both decoder targets through Three's texture-only state API. A
  // deleted array table can otherwise remain bound on a unit whose most
  // recent cached target was a 2D channel image, and Radix readback restores
  // that invalid array binding. Do this before deletion and preserve XR's
  // framebuffer, draw-buffer, viewport and all other rendering state.
  for (let unit = 0; unit < state.maxTextures; unit += 1) {
    const slot = gl.TEXTURE0 + unit;
    state.bindTexture(gl.TEXTURE_2D, null, slot);
    state.bindTexture(gl.TEXTURE_2D_ARRAY, null, slot);
  }
  state.activeTexture(active);
}

interface Decoder {
  writer: GpuArrayWriter;
  images: Record<ImageName, TslNode>;
  tables: GpuArrayReader<typeof TABLES>;
  width: TslNode;
  mins: TslNode;
  maxs: TslNode;
}

// labels: the label bundle (16 or 32 bits), none without SH
function makeDecoder(labels: ReturnType<typeof labelBundle> | undefined, expMap: boolean): Decoder {
  const images = Object.fromEntries(IMAGES.map((name) => [name, texture(placeholder)])) as Record<ImageName, TslNode>;
  const tables = new GpuArrayReader(TABLES);
  const width = uniform(1, "uint");
  const mins = uniform(new THREE.Vector3());
  const maxs = uniform(new THREE.Vector3());
  const outputs: Schema = labels ? { extSplats: Splats.EXT, shLabel: labels } : { extSplats: Splats.EXT };

  const writer = new GpuArrayWriter({
    outputs,
    write: (index, out) => {
      const coord = ivec2(int(index.mod(width)), int(index.div(width)));
      const bytes = (name: ImageName) => uvec4(images[name].load(coord).mul(255).add(0.5)).toVar();

      const lo = bytes("meansL");
      const hi = bytes("meansU");
      const v = mix(mins, maxs, vec3(lo.xyz).add(vec3(hi.xyz).mul(256)).div(65535)).toVar();
      const center = sign(v).mul(exp(abs(v)).sub(1));

      const q = bytes("quats");
      const a = tables.load("color", q.x).w.toVar();
      const b = tables.load("color", q.y).w.toVar();
      const c = tables.load("color", q.z).w.toVar();
      let quaternion: TslNode;
      if (expMap) {
        // v3: p in the unit ball, |p| = 1 a half turn
        const p = vec3(a, b, c).toVar();
        const r = length(p).toVar();
        const half = r.mul(Math.PI / 2).toVar();
        const k = select(r.greaterThan(1e-12), sin(half).div(max(r, 1e-12)), Math.PI / 2);
        quaternion = normalize(vec4(p.mul(k), cos(half)));
      } else {
        const r = sqrt(max(a.mul(a).add(b.mul(b)).add(c.mul(c)).oneMinus(), 0)).toVar();
        const mode = q.w.sub(uint(252)).toVar();
        quaternion = normalize(vec4(
          select(mode.equal(uint(0)), a, select(mode.equal(uint(1)), r, b)),
          select(mode.lessThanEqual(uint(1)), b, select(mode.equal(uint(2)), r, c)),
          select(mode.lessThanEqual(uint(2)), c, r),
          select(mode.equal(uint(0)), r, a),
        ));
      }

      const s = bytes("scales");
      const scales = vec3(tables.load("scale", s.x).x, tables.load("scale", s.y).y, tables.load("scale", s.z).z);
      const k = bytes("sh0");
      const rgb = vec3(tables.load("color", k.x).x, tables.load("color", k.y).y, tables.load("color", k.z).z);
      const opacity = tables.load("scale", k.w).w;

      const o = out as Record<string, Record<string, TslNode>>;
      GpuSplats.storeExt(o.extSplats as { extA: TslNode; extB: TslNode }, GpuSplats.Splat(center, scales, quaternion, rgb, opacity));
      if (labels) {
        const l = bytes("labels");
        // v3 labels have a third byte, stored in 32 bits past 65,536 entries
        o.shLabel.label.assign(expMap ? l.x.bitOr(l.y.shiftLeft(uint(8))).bitOr(l.z.shiftLeft(uint(16))) : l.x.bitOr(l.y.shiftLeft(uint(8))));
      }
    },
  });
  return { writer, images, tables, width, mins, maxs };
}

const decoders = new Map<string, Decoder>();
const decoderFor = (labels: ReturnType<typeof labelBundle> | undefined, expMap: boolean) => {
  const key = `${labels ? labels.channels.label : "none"}|${expMap}`;
  if (!decoders.has(key)) {
    decoders.set(key, makeDecoder(labels, expMap));
  }
  return decoders.get(key)!;
};

// The per-byte table of a file's meta, on the GPU
function tablesOf(renderer: WebGPURenderer, source: SogSource) {
  const [sx, sy, sz] = scaleTables(source.meta);
  const [cr, cg, cb] = colorTables(source.meta);
  const alpha = drawnAlphaTable(source.meta);
  const quat = quatTable(source.meta);
  const data = new ArrayData({ count: 256 }).addBundle("tables", TABLES);
  const { scale, color, sh } = data.bundles.tables.channels;
  for (let b = 0; b < 256; b += 1) {
    scale.data.set([sx[b], sy[b], sz[b], alpha[b]], b * 4);
    color.data.set([cr[b], cg[b], cb[b], quat[b]], b * 4);
  }
  if (source.meta.shN) {
    sh.data.set(shTable(source.meta));
  }
  return GpuArrays.fromData(renderer, data);
}

// --- The SH palette ---

interface PaletteWriter {
  writer: GpuArrayWriter;
  centroids: TslNode;
  tables: GpuArrayReader<typeof TABLES>;
}

// An ext palette's entries: element t is texel j = t % stride of entry
// n = t / stride, words 4 j .. 4 j + 3 of the entry, word k being
// coefficient k (zero past the degree's), the centroid texel at
// x = (n % 64) * coefficients + k, y = n / 64, its bytes looked up in the
// sh table
function makePaletteWriter(degree: ShDegree, stride: number): PaletteWriter {
  const centroids = texture(placeholder);
  const tables = new GpuArrayReader(TABLES);
  const coefficients = SH_COEFFICIENTS[degree];
  const writer = new GpuArrayWriter({
    outputs: { shPalette: ShPalette.BUNDLE },
    write: (index, out) => {
      const n = index.div(uint(stride)).toVar();
      const j = index.mod(uint(stride)).toVar();
      const x = n.mod(uint(64)).mul(uint(coefficients)).toVar();
      const y = int(n.div(uint(64))).toVar();
      const word = (w: number) => {
        const k = j.mul(uint(4)).add(uint(w)).toVar();
        const texel = uvec4(centroids.load(ivec2(int(x.add(k)), y)).mul(255).add(0.5)).toVar();
        const value = vec3(tables.load("sh", texel.x), tables.load("sh", texel.y), tables.load("sh", texel.z));
        return select(k.lessThan(uint(coefficients)), GpuEncoding.encodeExtRgb(value), uint(0));
      };
      (out.shPalette as Record<string, TslNode>).shEntries.assign(uvec4(word(0), word(1), word(2), word(3)));
    },
  });
  return { writer, centroids, tables };
}

const paletteWriters = new Map<string, PaletteWriter>();
function paletteWriterFor(degree: ShDegree, stride: number) {
  const key = `${degree}|${stride}`;
  if (!paletteWriters.has(key)) {
    paletteWriters.set(key, makePaletteWriter(degree, stride));
  }
  return paletteWriters.get(key)!;
}

// The ext palette from the centroid image, on the GPU (`tables`: the
// file's per-byte tables)
function decodePaletteGpu(renderer: WebGPURenderer, meta: SogMeta, image: ImageBitmap, tables: GpuArrays): { palette: GpuArrays; degree: number } {
  const { degree, size } = paletteShape(meta, image);
  const palette = GpuShPalette.create(renderer, { codec: "ext", degree, size });
  const stride = palette.bundle("shPalette").meta.stride as number;
  const centroids = imageTexture(image);
  const each = paletteWriterFor(degree, stride);
  each.centroids.value = centroids;
  each.tables.bind(tables, "tables");
  try {
    palette.write(each.writer, { at: 0, count: size * stride });
    return { palette, degree };
  } catch (error) { palette.dispose(); throw error; }
  finally { each.centroids.value = placeholder; each.tables.bind(); centroids.dispose(); }
}

// A SOG's images as ImageBitmaps (decoded off the main thread), ready for
// uploadSogGpu
export interface PreparedSog {
  source: SogSource;
  images: [ImageName, ImageBitmap | Pixels][];
  // The SH centroid image
  centroids?: ImageBitmap;
}

export async function prepareSogGpu(source: SogSource): Promise<PreparedSog> {
  source.signal?.throwIfAborted();
  const { meta } = source;
  const names: Partial<Record<ImageName, string>> = {
    meansL: meta.means.files[0], meansU: meta.means.files[1], quats: meta.quats.files[0], scales: meta.scales.files[0], sh0: meta.sh0.files[0],
    labels: meta.shN?.files[1],
  };
  const entries = Object.entries(names).filter((entry): entry is [ImageName, string] => entry[1] !== undefined);
  const owned = new Set<ImageBitmap>();
  const channels = new AbortController();
  const signal = source.signal ? AbortSignal.any([source.signal, channels.signal]) : channels.signal;
  const image = async (file: string) => {
    const bytes = await source.getFile(file, signal);
    signal.throwIfAborted();
    const bitmap = await decodeBitmap(bytes);
    if (signal.aborted) { bitmap.close(); signal.throwIfAborted(); }
    owned.add(bitmap);
    return bitmap;
  };
  const pending = entries.map(([, file]) => image(file));
  if (meta.shN) pending.push(image(meta.shN.files[0]));
  try {
    const bitmaps = await Promise.all(pending);
    const centroids = meta.shN ? bitmaps.pop() : undefined;
    const width = bitmaps[0].width, height = bitmaps[0].height;
    if (width * height < meta.count || bitmaps.some(bitmap => bitmap.width !== width || bitmap.height !== height)) throw new Error("SOG channel images have inconsistent dimensions or too few splats.");
    return { source, images: entries.map(([name], i) => [name, bitmaps[i]]), centroids };
  } catch (error) {
    channels.abort();
    // An image decoder already in progress cannot be canceled. Hold the
    // pager reservation until every sibling has returned its bitmap.
    await Promise.allSettled(pending);
    owned.forEach(bitmap => bitmap.close());
    throw error;
  }
}

// Frees a prepared SOG that will not be uploaded
export function closePrepared({ images, centroids }: PreparedSog) {
  images.forEach(([, image]) => (image instanceof ImageBitmap ? image.close() : undefined));
  centroids?.close();
}

// The textures and the writer passes (main thread, synchronous); the
// bitmaps are closed
export function uploadSogGpu(renderer: WebGPURenderer, prepared: PreparedSog): SogArrays {
  if (prepared.source.signal?.aborted) { closePrepared(prepared); prepared.source.signal.throwIfAborted(); }
  const { source, images, centroids } = prepared;
  const { meta } = source;
  const decoder = decoderFor(meta.shN ? labelBundle(meta.paletteSize) : undefined, meta.version === 3);
  const textures: THREE.Texture[] = [];
  let tables: GpuArrays | undefined;
  let arrays: GpuArrays | undefined;
  try {
    images.forEach(([name, bitmap]) => { const texture = imageTexture(bitmap); textures.push(texture); decoder.images[name].value = texture; });
    decoder.width.value = images[0][1].width;
    decoder.mins.value.fromArray(meta.means.mins);
    decoder.maxs.value.fromArray(meta.means.maxs);
    tables = tablesOf(renderer, source);
    decoder.tables.bind(tables, "tables");
    arrays = new GpuArrays({ renderer, bundles: decoder.writer.outputs, capacity: meta.count });
    arrays.write(decoder.writer, { at: 0, count: meta.count });
    const palette = centroids && decodePaletteGpu(renderer, meta, centroids, tables);
    const model = meta.model ?? "default";
    return palette ? { arrays, palette: palette.palette, degree: palette.degree, layout: "extSplats", model } : { arrays, degree: 0, layout: "extSplats", model };
  } catch (error) {
    arrays?.dispose();
    throw error;
  } finally {
    for (const name of IMAGES) decoder.images[name].value = placeholder;
    decoder.tables.bind();
    releaseDecoderBindings(renderer);
    textures.forEach(each => each.dispose());
    tables?.dispose();
    closePrepared(prepared);
  }
}

// One SOG decoded into GpuArrays of ext splats (with shLabel when it has
// SH) and its palette
export async function decodeSogGpu(renderer: WebGPURenderer, source: SogSource, { onProgress }: { onProgress?: Progress } = {}): Promise<SogArrays> {
  const prepared = await prepareSogGpu(source);
  onProgress?.(1, "decoding");
  return uploadSogGpu(renderer, prepared);
}
