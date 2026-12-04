// SPDX-License-Identifier: MIT
// Copyright (c) 2026 WORLD LABS TECHNOLOGIES, INC.
// Adapted from https://github.com/sparkjsdev/radix/blob/d28c7d31790dff721c5868b1ded17ce95dbc88da/examples/sogs/sog.ts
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
// PlayCanvas SOG (v3 and v2: codebooks) and SOGS (v1: per-channel ranges): the
// meta.json, where its files come from (SogSource: a meta.json URL with
// its WebPs beside it, a .sog / .zip archive, or dropped files), and the CPU
// decoder into a table of splats of a standard layout plus a per-splat
// palette label (bundle shLabel), with the palette of SH coefficients (an
// ext ShPalette of the centroids' codebook values) in a table of its own.
// Decoding follows
// PlayCanvas's reference loader and Spark's (spark-lib sogs.rs):
//   means   16-bit (means_l low byte, means_u high byte) between mins and
//           maxs, then sign(v) (exp |v| - 1)
//   quats   v1/v2: the three smallest components as (b / 255 - 0.5) sqrt 2;
//           alpha 252 + the index of the largest (x y z w), rebuilt positive.
//           v3: an exponential map p = (b - 128) / 127 in RGB, half angle
//           (pi / 2) |p| (specs/sog-format.md)
//   scales  log scales: v1 between mins and maxs, v2/v3 codebook[b]
//   sh0     color 0.5 + SH_C0 f_dc (v1 ranges, v2/v3 codebook); alpha a logit
//           between v1's ranges, v2's linear b / 255, or v3's (b / 204)^2,
//           which may exceed 1 and is drawn clamped to 1
//   shN     labels R | G << 8 (v3: | B << 16); centroid n at
//           x = (n % 64) * coefficients, y = n / 64, one RGB texel per
//           coefficient (v1 between the two ranges, v2/v3 codebook[b])
import { fetchWithRetry } from "../../../../shared/resilient-fetch.mjs";
import { ArrayData, Sh, ShPalette, SplatMath, Splats, defineBundle, type ShDegree, type SplatLayout } from "../vendor/radix-core.module.js";
import { decodePixels, type Pixels } from "./webp.js";
import { ZipArchive } from "./zip.js";
import { readBytes } from "./bytes.js";
import { inspectSogMeta, MAX_SOG_FILE_BYTES, SOG_FILE_SIZE_ERROR } from '../../../../shared/sog-metadata.mjs';

export const SH_C0 = 0.28209479177387814;

// Coefficients per color beyond the base color, by degree
export const SH_COEFFICIENTS = Sh.COEFFICIENTS;

export const LABEL_BUNDLE = Sh.LABEL;
// Palettes past 65,536 entries (SOG v3) take 32-bit labels; smaller ones keep
// Radix's 16-bit labels, so their memory is unchanged
export const WIDE_LABEL_BUNDLE = defineBundle({ label: "uint32" });
export const labelBundle = (paletteSize: number | undefined) => (paletteSize ?? 0) > 65536 ? WIDE_LABEL_BUNDLE : LABEL_BUNDLE;

// --- meta.json ---

export type SogModel = "default" | "antialiased" | "2dgs";

export interface SogMeta {
  version: 1 | 2 | 3;
  count: number;
  // How the scene was trained (absent: ordinary gaussians)
  model?: SogModel;
  means: { mins: number[]; maxs: number[]; files: string[] };
  scales: { mins?: number[]; maxs?: number[]; codebook?: number[]; files: string[] };
  quats: { files: string[] };
  sh0: { mins?: number[]; maxs?: number[]; codebook?: number[]; files: string[] };
  shN?: { mins?: number; maxs?: number; codebook?: number[]; files: string[] };
  // From the meta when it says (v2 bands, v1 shN.shape), else from the
  // centroid image when decoding
  degree?: number;
  paletteSize?: number;
}

interface RawMeta {
  version?: number;
  count?: number;
  means: { mins: number[]; maxs: number[]; files: string[]; shape?: number[] };
  scales: SogMeta["scales"];
  quats: { files: string[]; encoding?: string };
  sh0: SogMeta["sh0"];
  shN?: { mins?: number; maxs?: number; codebook?: (number | null)[]; files: string[]; count?: number; bands?: number; shape?: number[] };
}

// Codebooks may start with null: PlayCanvas extrapolates entry 0
function patchCodebook(codebook?: (number | null)[]): number[] | undefined {
  if (codebook && codebook[0] === null) {
    return [codebook[1]! + (codebook[1]! - codebook[255]!) / 255, ...codebook.slice(1) as number[]];
  }
  return codebook as number[] | undefined;
}

export function parseSogMeta(json: unknown): SogMeta {
  const {version, count, model} = inspectSogMeta(json);
  const raw = json as RawMeta;

  const meta: SogMeta = {
    version,
    count,
    ...(model ? { model } : {}),
    means: raw.means,
    scales: { ...raw.scales, codebook: patchCodebook(raw.scales.codebook) },
    quats: raw.quats,
    sh0: { ...raw.sh0, codebook: patchCodebook(raw.sh0.codebook) },
  };
  const shN = raw.shN;
  if (shN) {
    meta.shN = { ...shN, codebook: patchCodebook(shN.codebook) };
    if (version !== 1 && shN.bands) {
      meta.degree = Math.min(4, shN.bands);
    } else if (version === 1 && shN.shape) {
      const values = shN.shape[1];
      meta.degree = values >= 42 ? 3 : values >= 24 ? 2 : values >= 9 ? 1 : undefined;
    }
    meta.paletteSize = version !== 1 ? shN.count : undefined;
  }
  return meta;
}

// --- Where the files come from ---

export type Progress = (fraction: number, stage: string) => void;

// One SOG's meta and its files by the names meta.json gives
export interface SogSource {
  name: string;
  meta: SogMeta;
  signal?: AbortSignal;
  getFile(name: string, signal?: AbortSignal): Promise<Uint8Array<ArrayBuffer>>;
}

// What a URL or dropped files hold: one SOG, or a LoD scene's lod-meta.json
export type SogInput =
  | { kind: "sog"; source: SogSource }
  | { kind: "lod"; json: unknown; url: string };

// The bytes at `url`, reporting the download. Every download shares the
// scene request limiter, and a failed or stalled one is fetched again
// (../../../../shared/resilient-fetch.mjs); a canceled one is not.
export async function fetchBytes(url: string, onProgress?: Progress, stage = "downloading", signal?: AbortSignal): Promise<Uint8Array<ArrayBuffer>> {
  signal?.throwIfAborted();
  return fetchWithRetry(url, (response, active) => readResponseBytes(url, response, onProgress, stage, active), { signal });
}

function readResponseBytes(url: string, response: Response, onProgress: Progress | undefined, stage: string, signal: AbortSignal): Promise<Uint8Array<ArrayBuffer>> {
  if (!response.body) throw new Error(`${url}: HTTP ${response.status}`);
  const length = Number(response.headers.get("content-length")), encoding = response.headers.get("content-encoding");
  if (length > MAX_SOG_FILE_BYTES) {
    void response.body.cancel().catch(() => {});
    throw new Error(SOG_FILE_SIZE_ERROR);
  }
  const total = Number.isSafeInteger(length) && length > 0 ? length : 0;
  return readBytes(response.body, {
    length: !encoding || encoding.toLowerCase() === "identity" ? total : 0,
    limit: MAX_SOG_FILE_BYTES,
    limitError: SOG_FILE_SIZE_ERROR,
    signal,
    onRead: onProgress && ((received) => onProgress(total ? Math.min(received / total, 1) : 0, stage)),
  });
}

const baseName = (path: string) => path.split(/[\\/]/).pop() ?? path;
const MAX_METADATA_BYTES = 16 * 1024 * 1024;
const combinedSignal = (owner?: AbortSignal, channel?: AbortSignal) => owner && channel && owner !== channel ? AbortSignal.any([owner, channel]) : channel ?? owner;

function readFileBytes(file: File, signal?: AbortSignal, limit = MAX_SOG_FILE_BYTES, limitError = SOG_FILE_SIZE_ERROR) {
  signal?.throwIfAborted();
  if (file.size > limit) throw new Error(limitError);
  return readBytes(file.stream(), { length: file.size, limit, limitError, signal });
}

// meta.json may sit in a folder inside the archive: the files it names are
// in that folder
async function archiveSource(bytes: Uint8Array<ArrayBuffer>, name: string, signal?: AbortSignal): Promise<SogSource> {
  signal?.throwIfAborted();
  const zip = new ZipArchive(bytes);
  const metaName = [...zip.entries.keys()].filter((entry) => baseName(entry) === "meta.json").sort((a, b) => a.length - b.length)[0];
  if (!metaName) {
    throw new Error(`${name}: no meta.json in the archive`);
  }
  const prefix = metaName.slice(0, metaName.length - "meta.json".length);
  const metaBytes = await zip.read(metaName, signal, MAX_METADATA_BYTES);
  return {
    name,
    signal,
    meta: parseSogMeta(JSON.parse(new TextDecoder().decode(metaBytes))),
    getFile: (file, channelSignal) => zip.read(zip.entries.has(prefix + file) ? prefix + file : file, combinedSignal(signal, channelSignal)),
  };
}

// A SOG whose files sit beside meta.json at `url`
export function urlSource(url: string, json: unknown, onProgress?: Progress, signal?: AbortSignal): SogSource {
  return {
    name: url,
    signal,
    meta: parseSogMeta(json),
    getFile: (file, channelSignal) => fetchBytes(sogResourceUrl(file, url), onProgress, `downloading ${file}`, combinedSignal(signal, channelSignal)),
  };
}

// A URL (meta.json, lod-meta.json, .sog or .zip), archive bytes, a File
// (an archive), or the files of a dropped folder (meta.json and its WebPs)
export async function openSogInput(input: string | Uint8Array<ArrayBuffer> | File | File[], { name, onProgress, signal, requireArchive = false }: { name?: string; onProgress?: Progress; signal?: AbortSignal; requireArchive?: boolean } = {}): Promise<SogInput> {
  signal?.throwIfAborted();
  const archiveError = () => new Error("This object source must contain a single .sog archive.");
  if (Array.isArray(input)) {
    if (requireArchive) {
      if (input.length !== 1) throw archiveError();
      return openSogInput(input[0], { name, onProgress, signal, requireArchive });
    }
    const byName = new Map(input.map((file) => [baseName(file.webkitRelativePath || file.name), file]));
    const metaFile = byName.get("meta.json");
    if (!metaFile) {
      if (input.length === 1) {
        return openSogInput(input[0], { name, onProgress, signal });
      }
      throw new Error("Dropped files have no meta.json");
    }
    const metaBytes = await readFileBytes(metaFile, signal, MAX_METADATA_BYTES, "SOG metadata exceeds 16 MiB.");
    return {
      kind: "sog",
      source: {
        name: name ?? metaFile.webkitRelativePath ?? metaFile.name,
        signal,
        meta: parseSogMeta(JSON.parse(new TextDecoder().decode(metaBytes))),
        getFile: async (file, channelSignal) => {
          const active = combinedSignal(signal, channelSignal);
          active?.throwIfAborted();
          const found = byName.get(baseName(file));
          if (!found) {
            throw new Error(`Dropped files lack ${file}`);
          }
          return readFileBytes(found, active);
        },
      },
    };
  }

  if (input instanceof File) {
    const bytes = await readFileBytes(input, signal);
    if (ZipArchive.isZip(bytes)) {
      return { kind: "sog", source: await archiveSource(bytes, name ?? input.name, signal) };
    }
    if (requireArchive) throw archiveError();
    throw new Error(`${input.name}: a lone meta.json needs its WebPs (drop the folder, or all its files)`);
  }

  if (input instanceof Uint8Array) {
    if (input.byteLength > MAX_SOG_FILE_BYTES) throw new Error(SOG_FILE_SIZE_ERROR);
    if (requireArchive && !ZipArchive.isZip(input)) throw archiveError();
    return { kind: "sog", source: await archiveSource(input, name ?? "archive", signal) };
  }

  const url = new URL(input, location.href).href;
  const bytes = await fetchBytes(url, onProgress, "downloading", signal);
  if (ZipArchive.isZip(bytes)) {
    return { kind: "sog", source: await archiveSource(bytes, name ?? url, signal) };
  }
  if (requireArchive) throw archiveError();
  const json = JSON.parse(new TextDecoder().decode(bytes)) as Record<string, unknown>;
  if ("lodLevels" in json && "tree" in json) {
    return { kind: "lod", json, url };
  }
  return { kind: "sog", source: urlSource(url, json, onProgress, signal) };
}

/** Resolve a metadata resource without allowing script URLs or credentials. */
export function sogResourceUrl(name: string, base: string): string {
  if (typeof name !== "string" || !name || name.includes("\u0000")) throw new Error("SOG metadata contains an invalid resource name.");
  const url = new URL(name, base);
  if (!["http:", "https:"].includes(url.protocol) || url.username || url.password) throw new Error("SOG resources must use HTTP or HTTPS addresses without credentials.");
  return url.href;
}

// --- Decoding on the CPU ---

export interface SogImages {
  meansL: Pixels;
  meansU: Pixels;
  quats: Pixels;
  scales: Pixels;
  sh0: Pixels;
  centroids?: Pixels;
  labels?: Pixels;
}

export async function loadImages(source: SogSource, sh = true): Promise<SogImages> {
  const { meta } = source;
  const get = async (name: string) => {
    const bytes = await source.getFile(name, source.signal);
    source.signal?.throwIfAborted();
    return decodePixels(bytes);
  };
  const [meansL, meansU, quats, scales, sh0, centroids, labels] = await Promise.all([
    get(meta.means.files[0]), get(meta.means.files[1]), get(meta.quats.files[0]), get(meta.scales.files[0]), get(meta.sh0.files[0]),
    sh && meta.shN ? get(meta.shN.files[0]) : undefined, sh && meta.shN ? get(meta.shN.files[1]) : undefined,
  ]);
  return { meansL, meansU, quats, scales, sh0, centroids, labels };
}

// 256-entry tables of what a byte decodes to
const table = (f: (b: number) => number) => Float32Array.from({ length: 256 }, (_, b) => f(b));
const lerp = (min: number, max: number, b: number) => min + ((max - min) * b) / 255;

export function scaleTables(meta: SogMeta): Float32Array[] {
  const { codebook, mins, maxs } = meta.scales;
  return [0, 1, 2].map((axis) => table((b) => Math.exp(codebook ? codebook[b] : lerp(mins![axis], maxs![axis], b))));
}

export function colorTables(meta: SogMeta): Float32Array[] {
  const { codebook, mins, maxs } = meta.sh0;
  return [0, 1, 2].map((c) => table((b) => 0.5 + SH_C0 * (codebook ? codebook[b] : lerp(mins![c], maxs![c], b))));
}

// A byte's stored opacity: up to 1.5625 in v3, where above 1 is the mass a
// decimator merged into one splat
export function alphaTable(meta: SogMeta): Float32Array {
  const { mins, maxs } = meta.sh0;
  return table((b) => (meta.version === 3 ? (b / 204) ** 2 : meta.version === 2 ? b / 255 : 1 / (1 + Math.exp(-lerp(mins![3], maxs![3], b)))));
}

// The opacity drawn. Radix gives opacity above 1 a meaning of its own (its
// LoD inflation), and has no opaque-core profile for SOG's, so it is clamped
// to 1, as the format requires of such renderers (specs/sog-format.md).
export function drawnAlphaTable(meta: SogMeta): Float32Array {
  return alphaTable(meta).map((alpha) => Math.min(alpha, 1));
}

// A byte's quaternion component: v1/v2 smallest-three, v3 exponential map
export function quatTable(meta: SogMeta): Float32Array {
  return table((b) => (meta.version === 3 ? (b - 128) / 127 : (b / 255 - 0.5) * Math.SQRT2));
}

// The v3 rotation of exponential-map components p (each (b - 128) / 127)
export function expMapQuat(px: number, py: number, pz: number, out: { x: number; y: number; z: number; w: number }) {
  const r = Math.sqrt(px * px + py * py + pz * pz);
  const half = (Math.PI / 2) * r;
  const k = r > 1e-12 ? Math.sin(half) / r : Math.PI / 2;
  out.x = px * k;
  out.y = py * k;
  out.z = pz * k;
  out.w = Math.cos(half);
  return out;
}

export function shTable(meta: SogMeta): Float32Array {
  const shN = meta.shN!;
  return table((b) => (shN.codebook ? shN.codebook[b] : lerp(shN.mins!, shN.maxs!, b)));
}

// The degree and the palette's size, from the meta or the centroid image
export function paletteShape(meta: SogMeta, centroids: { width: number; height: number }) {
  const degree = meta.degree ?? (SH_COEFFICIENTS as readonly number[]).indexOf(centroids.width / 64);
  if (degree < 1) {
    throw new Error(`SOG centroid image ${centroids.width} wide matches no SH degree`);
  }
  return { degree: degree as ShDegree, size: Math.min(meta.paletteSize ?? 64 * centroids.height, 64 * centroids.height) };
}

// The SH palette from the centroid image: ext entries of the centroid
// bytes' codebook values (value k * 3 + c is coefficient k's channel c)
export function decodePalette(meta: SogMeta, centroids: Pixels): { palette: ShPalette; degree: ShDegree } {
  const { degree, size } = paletteShape(meta, centroids);
  const coefficients = SH_COEFFICIENTS[degree];
  const book = shTable(meta);
  const palette = ShPalette.create({ codec: "ext", degree, size });
  const coeffs = new Float32Array(Sh.VALUES);
  for (let n = 0; n < size; n += 1) {
    const texel = (n >> 6) * centroids.width + (n & 63) * coefficients;
    for (let k = 0; k < coefficients; k += 1) {
      for (let c = 0; c < 3; c += 1) {
        coeffs[k * 3 + c] = book[centroids.rgba[(texel + k) * 4 + c]];
      }
    }
    palette.set(n, coeffs);
  }
  return { palette, degree };
}

export interface DecodedSog {
  // Splats of the asked layout, plus bundle shLabel with SH
  data: ArrayData;
  palette?: ShPalette;
  degree: number;
  meta: SogMeta;
}

export async function decodeSog(source: SogSource, { layout = "extSplats", onProgress, sh = true }: {
  layout?: SplatLayout;
  onProgress?: Progress;
  sh?: boolean;
} = {}): Promise<DecodedSog> {
  const { meta } = source;
  const images = await loadImages(source, sh);
  source.signal?.throwIfAborted();
  onProgress?.(0, "decoding");

  const count = meta.count;
  const { meansL, meansU, quats, scales, sh0, centroids, labels } = images;
  const width = meansL.width, height = meansL.height;
  if (width * height < count || [meansU, quats, scales, sh0, ...(labels ? [labels] : [])].some(image => image.width !== width || image.height !== height)) throw new Error("SOG channel images have inconsistent dimensions or too few splats.");
  const data = Splats.make(count, { layout }) as unknown as ArrayData;
  const encode = Splats.encoder(Splats.get(data).bundle);
  const [sx, sy, sz] = scaleTables(meta);
  const [cr, cg, cb] = colorTables(meta);
  const alpha = drawnAlphaTable(meta);
  const quat = quatTable(meta);
  const expMap = meta.version === 3;
  const { mins, maxs } = meta.means;
  const unlog = (v: number) => Math.sign(v) * (Math.exp(Math.abs(v)) - 1);

  const s = Splats.makeExtSplat();
  s.roughness = 0;
  const q = { x: 0, y: 0, z: 0, w: 1 };
  const lo = meansL.rgba, hi = meansU.rgba, qs = quats.rgba, ss = scales.rgba, cs = sh0.rgba;
  for (let i = 0; i < count; i += 1) {
    const i4 = i * 4;
    s.center.x = unlog(mins[0] + ((maxs[0] - mins[0]) * (lo[i4] | (hi[i4] << 8))) / 65535);
    s.center.y = unlog(mins[1] + ((maxs[1] - mins[1]) * (lo[i4 + 1] | (hi[i4 + 1] << 8))) / 65535);
    s.center.z = unlog(mins[2] + ((maxs[2] - mins[2]) * (lo[i4 + 2] | (hi[i4 + 2] << 8))) / 65535);

    const a = quat[qs[i4]], b = quat[qs[i4 + 1]], c = quat[qs[i4 + 2]];
    if (expMap) {
      expMapQuat(a, b, c, q);
    } else {
      const r = Math.sqrt(Math.max(0, 1 - a * a - b * b - c * c));
      const mode = qs[i4 + 3] - 252;
      q.x = mode === 0 ? a : mode === 1 ? r : b;
      q.y = mode <= 1 ? b : mode === 2 ? r : c;
      q.z = mode <= 2 ? c : r;
      q.w = mode === 0 ? r : a;
    }
    SplatMath.normalizeQuat(q, s.quaternion);

    s.scales.x = sx[ss[i4]];
    s.scales.y = sy[ss[i4 + 1]];
    s.scales.z = sz[ss[i4 + 2]];
    s.rgb.r = cr[cs[i4]];
    s.rgb.g = cg[cs[i4 + 1]];
    s.rgb.b = cb[cs[i4 + 2]];
    s.opacity = alpha[cs[i4 + 3]];
    encode(i, s);
    if ((i & 0xffff) === 0) {
      source.signal?.throwIfAborted();
      onProgress?.(i / count, "decoding");
      await new Promise<void>(resolve => setTimeout(resolve, 0));
    }
  }

  if (!centroids || !labels) {
    return { data, degree: 0, meta };
  }
  const label = data.addBundle("shLabel", labelBundle(meta.paletteSize)).bundles.shLabel.channels.label.data;
  const l = labels.rgba;
  for (let i = 0; i < count; i += 1) {
    label[i] = l[i * 4] | (l[i * 4 + 1] << 8) | (meta.version === 3 ? l[i * 4 + 2] << 16 : 0);
  }
  const { palette, degree } = decodePalette(meta, centroids);
  return { data, palette, degree, meta };
}
