// The sentence of a failure, as a person should read it (specs/state-audit.md). A desktop call that fails reaches
// the page as "Error: Error invoking remote method 'project:save': Error: The folder …"; String(error) shows all of
// that. problemText keeps only the sentence the desktop side wrote. This file imports nothing, so the tests load it
// with Node's type stripping.

const prefixes = [
  /^Error invoking remote method '[^']*':\s*/,
  /^(?:Uncaught\s+)?(?:[A-Z][A-Za-z]*)?Error:\s*/,
];

/** The readable sentence of `error`; `fallback` when there is none. */
export function problemText(error: unknown, fallback = 'Something went wrong. Try again.'): string {
  let text = error instanceof Error ? error.message : typeof error === 'string' ? error : error == null ? '' : String(error);
  for (let changed = true; changed;) {
    changed = false;
    for (const prefix of prefixes) {
      const next = text.replace(prefix, '');
      if (next !== text) { text = next; changed = true; }
    }
  }
  text = text.trim();
  if (!text || text === '[object Object]' || text === 'undefined' || text === 'null') return fallback;
  return text;
}
