// A number with its noun, singular for one (specs/state-audit.md): "1 file", "3 files", never "1 files".
// This file imports nothing, so the tests load it with Node's type stripping.

/** "1 scene", "0 scenes", "12 scenes". `plural` defaults to the singular with an s. */
export function countOf(n: number, singular: string, plural = singular + 's'): string {
  return `${n} ${n === 1 ? singular : plural}`;
}

/** "3 of 5 views", "1 of 1 scene": the noun follows the total. */
export function shownOf(shown: number, total: number, singular: string, plural = singular + 's'): string {
  return `${shown} of ${countOf(total, singular, plural)}`;
}
