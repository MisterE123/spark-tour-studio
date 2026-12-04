// A sentence that reaches the screen unfinished (specs/state-audit.md): a "{placeholder}" no value filled, or
// "undefined", "NaN" or "null" where a value should be. `unfilledText` finds them; `watchUnfilledText`, installed by
// the editor and the viewer in development builds only, throws when one is shown, so every browser check that
// collects page errors fails on it. Text a person typed (inputs, rich text being edited) and code are not checked.
// This file imports nothing, so the tests load it with Node's type stripping.

const placeholder = /\{[A-Za-z][A-Za-z0-9 _/-]{0,40}\}/;
const missingValue = /(?:^|[^\w.-])(undefined|NaN|null)(?![\w-])/;

/** The unfinished part of `text`, or '' when it reads as finished. */
export function unfilledText(text: string): string {
  return placeholder.exec(text)?.[0] ?? missingValue.exec(text)?.[1] ?? '';
}

const skipped = 'script,style,code,pre,textarea,[contenteditable="true"],[contenteditable=""],[data-unfilled-ok]';

/** Development only: throw (as an uncaught error, on its own task) when shown text is unfinished. */
export function watchUnfilledText(root: Node = document.body): () => void {
  const reported = new Set<string>();
  const check = (node: Node) => {
    const element = node.nodeType === 3 ? node.parentElement : node as Element;
    if (!element || element.closest?.(skipped)) return;
    const value = node.nodeType === 3 ? node.textContent || '' : '';
    const texts = node.nodeType === 3 ? [value] : ['aria-label', 'title', 'placeholder'].map(name => (node as Element).getAttribute?.(name) || '');
    for (const text of texts) {
      const found = unfilledText(text);
      if (!found || reported.has(text)) continue;
      reported.add(text);
      setTimeout(() => { throw new Error(`Unfinished text on screen ("${found}"): ${text.slice(0, 160)}`); });
    }
  };
  const walk = (node: Node) => {
    check(node);
    if (node.nodeType !== 1 || (node as Element).closest(skipped)) return;
    for (const child of Array.from(node.childNodes)) walk(child);
  };
  const observer = new MutationObserver(records => {
    for (const record of records) {
      if (record.type === 'characterData') check(record.target);
      else if (record.type === 'attributes') check(record.target);
      else record.addedNodes.forEach(walk);
    }
  });
  observer.observe(root, {subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ['aria-label', 'title', 'placeholder']});
  walk(root);
  return () => observer.disconnect();
}
