// The guided setup's recommendation (specs/publishing/cloudflare/README.md 5.5, plan CF9) and the management
// view's estimate (5.6, 10). Pure functions: tour facts and answers in, one card or one estimate out. No network.

// Cloudflare's published limits and prices as read on 3 December 2026 (README 2.1, 10).
export const LIMITS = {freeFiles: 20_000, paidFiles: 100_000, fileBytes: 25 * 1024 * 1024, freeWorkers: 100, paidWorkers: 500, freeStorageGB: 10} as const;
export const PRICES = {paidPlan: 5, storagePerGB: 0.015} as const;

export interface TourFacts {bytes: number; files?: number; largeFiles?: number; largeBytes?: number}
export type WhereAnswer = 'cloudflare' | 'own-on-cloudflare' | 'elsewhere';
export interface Answers {where: WhereAnswer; plan: 'paid' | 'free'}
export type CardKind = 'free' | 'storage' | 'paid' | 'too-many' | 'keep-free-impossible';
export interface Recommendation {
  card: CardKind;
  /** Studio adds an address on the author's domain after the first publish. */
  ownAddress: boolean;
  /** What only the author does in Cloudflare. */
  todo: 'nothing' | 'storage' | 'paid';
  /** Question 2 is asked only for a tour over the free plan's files. */
  askPlan: boolean;
  /** Rows of Compare other ways that apply to this tour. */
  compareRows: ('free' | 'storage' | 'paid' | 'own' | 'elsewhere')[];
}

export function recommend(facts: TourFacts, answers: Answers): Recommendation {
  const files = facts.files ?? 0, large = (facts.largeFiles ?? 0) > 0;
  const ownAddress = answers.where === 'own-on-cloudflare';
  const askPlan = files > LIMITS.freeFiles && files <= LIMITS.paidFiles;
  const rows: Recommendation['compareRows'] = [];
  if (files <= LIMITS.freeFiles) rows.push(large ? 'storage' : 'free');
  rows.push('paid');
  if (answers.where !== 'cloudflare') rows.push('own');
  if (answers.where === 'elsewhere') rows.push('elsewhere');
  if (files > LIMITS.paidFiles) return {card: 'too-many', ownAddress, todo: 'nothing', askPlan: false, compareRows: []};
  if (askPlan && answers.plan === 'free') return {card: 'keep-free-impossible', ownAddress, todo: 'nothing', askPlan, compareRows: rows};
  if (askPlan) return {card: 'paid', ownAddress, todo: 'paid', askPlan, compareRows: rows};
  if (large) return {card: 'storage', ownAddress, todo: 'storage', askPlan, compareRows: rows};
  return {card: 'free', ownAddress, todo: 'nothing', askPlan, compareRows: rows};
}

export interface EstimateTour {name: string; files?: number; storageBytes?: number}
export interface Estimate {perTour: Record<string, number>; needsPaid: string[]; paidPlan: boolean; total: number}

/** README 5.6: per tour $0 plus its storage beyond the free 10 GB; $5 once for the account when any tour or the account needs the paid plan. */
export function estimate(tours: EstimateTour[], workers: {count: number}): Estimate {
  const needsPaid = tours.filter(t => (t.files ?? 0) > LIMITS.freeFiles).map(t => t.name);
  const paidPlan = needsPaid.length > 0 || workers.count > LIMITS.freeWorkers;
  const storedGB = tours.reduce((sum, t) => sum + (t.storageBytes ?? 0) / 1e9, 0);
  const overGB = Math.max(0, storedGB - LIMITS.freeStorageGB);
  const perTour: Record<string, number> = {};
  for (const t of tours) {
    const share = storedGB > 0 ? (t.storageBytes ?? 0) / 1e9 / storedGB : 0;
    perTour[t.name] = Math.round(overGB * share * PRICES.storagePerGB * 100) / 100;
  }
  const total = Math.round(((paidPlan ? PRICES.paidPlan : 0) + overGB * PRICES.storagePerGB) * 100) / 100;
  return {perTour, needsPaid, paidPlan, total};
}
