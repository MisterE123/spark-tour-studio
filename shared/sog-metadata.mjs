// SPDX-License-Identifier: MIT
// SOG and LoD validation shared with the adapted World Labs SOGS example.
// Copyright (c) 2026 WORLD LABS TECHNOLOGIES, INC. See src/rendering/radix/vendor/LICENSE.
export const MAX_SOG_FILE_BYTES = 2_147_483_647;
export const SOG_FILE_SIZE_ERROR = 'This SOG resource exceeds the 2 GB file limit. Use a streamed LoD export.';
const resourceName = value => typeof value === 'string' && value.length > 0 && !value.includes('\0');
const resources = (value, length) => Array.isArray(value) && value.length === length && value.every(resourceName);
const numbers = (value, length) => Array.isArray(value) && value.length === length && value.every(Number.isFinite);
const integer = (value, minimum = 0) => Number.isSafeInteger(value) && value >= minimum;
const codebook = values => Array.isArray(values) && values.length === 256 && values.every((value, index) => Number.isFinite(value) || (index === 0 && value === null));

// What `model` may say: how the scene was trained, and so how it must be
// drawn (specs/sog-format.md). Absent means ordinary gaussians.
export const SOG_MODELS = Object.freeze(['default', 'antialiased', '2dgs']);
// The palette image has 64 entries per row; past 4,096 rows (the height
// every WebGL2 device loads) Studio cannot decode it. splat-transform never
// writes more, and the format asks writers to keep within it.
export const MAX_SOG_PALETTE = 262144;
const BLIND_TYPES = ['u8', 'u16', 'u24', 'u32', 'f16', 'f32', 'unorm8', 'unorm16'];

/** @returns {'default' | 'antialiased' | '2dgs' | undefined} */
export function sogModel(value) {
  if (value === undefined) return undefined;
  if (!SOG_MODELS.includes(value)) {
    throw Error(`This SOG says it was trained as ${JSON.stringify(String(value)).slice(0, 80)}, which Studio does not know how to draw. Studio draws ordinary, "antialiased" and "2dgs" scenes.`);
  }
  return value;
}

export function inspectSogMeta(meta) {
  if (!meta || typeof meta !== 'object' || !Array.isArray(meta.means?.files) || !Array.isArray(meta.quats?.files) || !Array.isArray(meta.sh0?.files)) {
    throw Error('Not a SOG meta.json.');
  }
  if (![undefined, 1, 2, 3].includes(meta.version)) throw Error('This SOG metadata version is not supported.');
  /** @type {1 | 2 | 3} */
  const version = meta.version ?? 1;
  const model = sogModel(meta.model);
  const { means, scales, quats, sh0, shN, opacity, blind } = meta;
  if (version === 1 && quats.encoding && quats.encoding !== 'quaternion_packed') throw Error(`SOGS quaternion encoding ${quats.encoding} is not supported.`);
  const count = version === 1 ? means.shape?.[0] : meta.count;
  if (!integer(count, 1) || count > 100_000_000) throw Error('SOG meta.json has no valid splat count.');
  if (!resources(means.files, 2) || !resources(scales?.files, 1) || !resources(quats.files, 1) || !resources(sh0.files, 1) || !numbers(means.mins, 3) || !numbers(means.maxs, 3)) {
    throw Error('SOG metadata has invalid position bounds or channel files.');
  }
  if (means.mins.some((min, axis) => min > means.maxs[axis] || !Number.isFinite(Math.expm1(Math.abs(min))) || !Number.isFinite(Math.expm1(Math.abs(means.maxs[axis]))))) {
    throw Error('SOG position bounds are not finite and ordered.');
  }
  if (version === 1) {
    if (!numbers(scales.mins, 3) || !numbers(scales.maxs, 3) || !numbers(sh0.mins, 4) || !numbers(sh0.maxs, 4)) throw Error('SOGS channel ranges are invalid.');
  } else if (!codebook(scales.codebook) || !codebook(sh0.codebook) || (shN && !codebook(shN.codebook))) {
    throw Error('SOG channel codebooks are invalid.');
  }
  // Version 3 stores opacity up to 1.5625 and says so here.
  if (opacity !== undefined && (version !== 3 || !(Number.isFinite(opacity?.max) && opacity.max > 1 && opacity.max <= 1.5625))) throw Error('SOG opacity range is invalid.');
  if (shN) {
    if (!resources(shN.files, 2) || (version === 1 && (!Number.isFinite(shN.mins) || !Number.isFinite(shN.maxs)))) throw Error('SOG spherical-harmonics metadata is invalid.');
    // Older version 2 writers omitted the degree. The decoder infers it from the image.
    if (version === 2 && shN.bands !== undefined && (!integer(shN.bands, 1) || shN.bands > 3)) throw Error('Invalid SOG harmonic degree.');
    if (version === 3 && (!integer(shN.bands, 1) || shN.bands > 4)) throw Error('Invalid SOG harmonic degree.');
    if ((version === 3 || version === 2 && shN.count !== undefined) && (!integer(shN.count, 1) || shN.count > (version === 3 ? 2 ** 24 : 65536))) throw Error('SOG spherical-harmonics palette size is invalid.');
    if (version === 3 && shN.count > MAX_SOG_PALETTE) {
      throw Error(`This SOG's color palette has ${shN.count.toLocaleString('en-US')} entries, more than the ${MAX_SOG_PALETTE.toLocaleString('en-US')} that fit in an image every graphics device can load. Export it again with splat-transform's --sh-palette-size ${MAX_SOG_PALETTE} option.`);
    }
  }
  // Blind data is per-splat application data. Studio does not draw it but
  // keeps its textures with the scene, so the SOG stays complete.
  if (blind !== undefined && (version !== 3 || !Array.isArray(blind) || blind.length > 64 || !blind.every(texture => resources(texture?.files, 1) && Array.isArray(texture.fields) && texture.fields.length > 0 && texture.fields.length <= 4 &&
    texture.fields.every(field => resourceName(field?.name) && BLIND_TYPES.includes(field.type) && (field.range === undefined || numbers(field.range, 2)))))) {
    throw Error('SOG blind data is invalid.');
  }
  return { version, count, model, files: [...new Set([means, scales, quats, sh0, shN, ...(blind ?? [])].filter(Boolean).flatMap(channel => channel.files))] };
}

export function inspectSogLod(meta) {
  if (!meta || ![undefined, 1].includes(meta.version) || !integer(meta.lodLevels, 1) || meta.lodLevels > 32 || !Array.isArray(meta.filenames) || !meta.filenames.length || meta.filenames.length > 100_000 || !meta.filenames.every(resourceName)) {
    throw Error('Invalid Streamed SOG manifest.');
  }
  const { lodLevels, filenames, environment, counts } = meta;
  // The manifest's model applies to every chunk it streams.
  const model = sogModel(meta.model);
  if (environment != null && !resourceName(environment)) throw Error('Invalid Streamed SOG environment.');
  if (counts !== undefined && (!Array.isArray(counts) || counts.length !== lodLevels || counts.some(count => !integer(count)) || !counts[0])) throw Error('Invalid Streamed SOG detail counts.');

  const stack = [meta.tree], seen = new Set(), leaves = [];
  const fileLevel = new Int8Array(filenames.length).fill(-1);
  const required = new Uint32Array(filenames.length);
  while (stack.length) {
    const node = stack.pop();
    const { min, max } = node?.bound ?? {};
    if (!numbers(min, 3) || !numbers(max, 3) || min.some((value, axis) => value > max[axis] || Math.abs(value) > 3.4e38 || Math.abs(max[axis]) > 3.4e38) || seen.has(node) || seen.size >= 2_000_000) {
      throw Error('SOG LoD contains invalid or excessive bounds.');
    }
    seen.add(node);
    const children = node.children ?? [];
    if (!Array.isArray(children) || children.length > 100_000) throw Error('SOG LoD contains invalid children.');
    for (const child of children) stack.push(child);
    if (node.lods == null && children.length) continue;
    if (!node.lods || typeof node.lods !== 'object') throw Error('SOG LoD contains an empty leaf.');
    let lods = node.lods;
    let hasRange = false;
    for (const [key, range] of Object.entries(node.lods)) {
      const level = Number(key);
      if (String(level) !== key || !integer(level) || level >= lodLevels) throw Error('SOG LoD contains an invalid splat range.');
      // JSON serializes holes in a legacy level array as null. The renderer
      // uses sparse levels to find the next available coarser range.
      if (range == null) {
        if (lods === node.lods) lods = {...node.lods};
        delete lods[key];
        continue;
      }
      if (!integer(range.file) || range.file >= filenames.length || !integer(range.offset) || !integer(range.count) || range.offset + range.count > 0xffffffff) {
        throw Error('SOG LoD contains an invalid splat range.');
      }
      if (!range.count) continue;
      if (fileLevel[range.file] !== -1 && fileLevel[range.file] !== level) throw Error('One SOG LoD file is assigned to several levels.');
      fileLevel[range.file] = level;
      required[range.file] = Math.max(required[range.file], range.offset + range.count);
      hasRange = true;
    }
    if (!hasRange) throw Error('SOG LoD contains an empty leaf.');
    leaves.push(lods === node.lods ? node : {...node, lods});
    if (leaves.length > 1_000_000 || leaves.length * lodLevels > 8_000_000) throw Error('SOG LoD contains an unsupported number of leaf ranges.');
  }
  return { leaves, fileLevel, required, model };
}
