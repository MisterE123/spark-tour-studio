import { SplatCollection, SplatGenerator } from "../../src/rendering/radix/vendor/radix.module.js";

// A rank belongs to the original Radix collection. Its index is not a stored
// SOG index: individual objects can concatenate several disjoint file ranges.
export function sourceIndices(rank, threshold, object, rows, storedCount) {
  const { offset, object: { count } } = object;
  if (rows.length === 0 || rows.length % 2 || rows[0] !== 0 || offset + count > rank.length)
    throw Error("Invalid source range table");
  let kept = 0;
  for (let i = offset; i < offset + count; i++)
    if (rank[i] && rank[i] <= threshold) kept++;
  const result = new Uint32Array(kept);
  let out = 0;
  for (let r = 0; r < rows.length; r += 2) {
    const start = rows[r], stored = rows[r + 1], end = rows[r + 2] ?? count;
    if (end <= start || end > count || stored + end - start > storedCount)
      throw Error("Source range exceeds its SOG file");
    for (let i = start; i < end; i++) {
      const value = rank[offset + i];
      if (value && value <= threshold) result[out++] = stored + i - start;
    }
  }
  return result;
}

export async function compactInputs(renderer, stream, anchor) {
  const original = stream.collection;
  const tables = [];
  for (const mapped of original.objects) {
    const data = mapped.object.data;
    if (data.selection?.count || (data.tint && data.tint.getHex() !== 0xffffff))
      throw Error("This benchmark expects ordinary unmodified scene color");
    const table = data.ranges && await data.ranges.read({ bundles: ["ranges"] });
    tables.push(table ? table.bundles.ranges.channels.range.data.slice(0, table.count * 2) : Uint32Array.of(0, 0));
  }
  const layout = original.objects.map(({object, offset}, i) => {
    const file = stream.files.find(f => f.gpu?.arrays === object.data.splats) ?? stream.environment;
    if (!file || file.gpu?.arrays !== object.data.splats) throw Error("Unknown SOG file");
    return [new URL(file.url).pathname.split("/").slice(-2).join("/"), offset, object.count, Array.from(tables[i])];
  });
  const signature = await digest(new TextEncoder().encode(JSON.stringify({ version: 1, anchor, layout })));
  function build(rank, threshold) {
    if (rank.length !== original.count) throw Error("Rank length differs from source collection");
    const objects = [];
    try {
      for (const [i, mapped] of original.objects.entries()) {
        const {data, matrixWorld, params} = mapped.object;
        const indices = sourceIndices(rank, threshold, mapped, tables[i], data.splats.count);
        if (!indices.length) continue;
        const generator = SplatGenerator.forArrays(data.splats, { remap: "indices", shPalette: data.palette });
        const gpu = SplatGenerator.indices(renderer, indices);
        objects.push({ generator, data: {splats: data.splats, indices: gpu, shPalette: data.palette},
          matrixWorld, params, count: indices.length, release: () => gpu.dispose() });
      }
      return new SplatCollection(objects);
    } catch (error) {
      objects.forEach(object => object.release());
      throw error;
    }
  }
  return { original, signature, build };
}

export async function digest(bytes) {
  const hash = await crypto.subtle.digest("SHA-256", bytes);
  return [...new Uint8Array(hash)].map(byte => byte.toString(16).padStart(2, "0")).join("");
}
