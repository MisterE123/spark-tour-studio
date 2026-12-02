import type {LevelChains} from './lod';

const MAX_EXCHANGES = 4;
const MAX_BUDGET_SHARE = .18;

// The distance fit can afford dozens of intermediate levels and still leave
// every surface at the center one step short of the authored finest level.
// Exchange some of those peripheral upgrades for measured central surfaces.
// A donor always keeps a valid representation. A failed exchange is atomic.
export function finishVisibleSurfaces(chains: LevelChains, support: Float32Array, rankScale: Float32Array,
    out: Int8Array, previous: Int8Array | undefined, allowed: Uint8Array | undefined, budget: number, total: number,
    protectedDonors?:Uint8Array) {
  if (!Number.isFinite(budget) || !Number.isFinite(total) || total < 0 || total > budget || budget <= 0) return total;
  const {span, rangeMin, level, count} = chains;
  const band = (selected: number) => Math.max(0, Math.min(span - 1, selected - rangeMin));
  const candidates: {leaf: number; to: number; cost: number; score: number}[] = [];
  const donors: number[] = [];
  let allowance = Math.floor(budget * MAX_BUDGET_SHARE);
  for (let leaf = 0; leaf < out.length; leaf++) {
    const current = out[leaf];
    if (current < 0) continue;
    const first = leaf * span;
    const selected = band(current);
    const currentCost = count[first + selected];
    if (level[first + selected] !== current || !(currentCost > 0)) continue;
    if (!protectedDonors?.[leaf] && support[leaf] < .01 && selected < span - 1) donors.push(leaf);

    const target = level[first];
    const targetCost = count[first];
    const allowedBand = allowed?.[leaf] ?? 0;
    // A missing level can make multiple bands refer to the same real range.
    // Honor the allowed representation rather than its band number.
    if (allowedBand >= span || level[first + allowedBand] !== target || !(target >= 0 && target < current && targetCost > 0)) continue;
    const cost = targetCost - currentCost;
    if (support[leaf] > .025 && cost >= 0 && cost <= allowance) {
      const retain = previous?.[leaf] === target ? 1.2 : 1;
      candidates.push({leaf, to: target, cost, score: retain * support[leaf] / Math.sqrt(Math.max(2048, cost))});
    }
  }
  if (!candidates.length) return total;
  candidates.sort((a, b) => b.score - a.score);
  donors.sort((a, b) => rankScale[b] - rankScale[a]);

  let completed = 0;
  const changes: {leaf: number; to: number; saves: number}[] = [];
  for (const candidate of candidates) {
    if (candidate.cost > allowance) continue;
    let deficit = total + candidate.cost - budget;
    changes.length = 0;
    for (const leaf of donors) {
      if (deficit <= 0) break;
      const first = leaf * span;
      const current = out[leaf];
      const from = band(current);
      const currentCost = count[first + from];
      let to = current, saves = 0;
      // Use the first coarser representation that covers the remaining
      // deficit. If none does, use the best partial payment it can make.
      for (let b = from + 1; b < span; b++) {
        const next = level[first + b];
        const nextCost = count[first + b];
        if (!(next > current && nextCost > 0)) continue;
        const saving = currentCost - nextCost;
        if (saving <= saves) continue;
        to = next;
        saves = saving;
        if (saves >= deficit) break;
      }
      if (saves > 0) {
        changes.push({leaf, to, saves});
        deficit -= saves;
      }
    }
    if (deficit > 0) continue;
    for (const {leaf, to, saves} of changes) {
      out[leaf] = to;
      total -= saves;
    }
    out[candidate.leaf] = candidate.to;
    total += candidate.cost;
    allowance -= candidate.cost;
    if (++completed === MAX_EXCHANGES) break;
  }
  return total;
}
