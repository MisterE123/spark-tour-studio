// The VR home panel's layout (specs/vr-home README section 5, plan T5).
// Pure: numbers and strings in, numbers and strings out. No Three, no DOM, no runtime.
// Lengths are metres in the panel's own space, measured from its top-left corner, at xrUnit 1.

export const HOME_WIDTH = 1.36;
export const HOME_PAD = 0.06;
export const CARD = Object.freeze({ width: 0.385, height: 0.29, imageHeight: 0.217, strip: 0.075, gap: 0.0425, rowGap: 0.04 });
export const HERO = Object.freeze({ width: 0.72, imageHeight: 0.405, strip: 0.075 });
export const PAGE_SIZE = 6;
export const COLUMNS = 3;
/** The description starts this far down the panel (below the Enter tour button) and runs in lines of 20 mrad x 1.4 at 1.6 m. */
export const DESCRIPTION_TOP = 0.2;
export const DESCRIPTION_LINE = 0.0448;
/** The panel grows with the description up to this many lines (about 1.45 m tall with two rows of cards); past it the description scrolls in a window of this many lines. */
export const DESCRIPTION_MAX_LINES = 7;
/** Where the header ends for a description shown in this many lines (none: the title block alone). */
export function headerBottom(lines = 0) {
 return round(lines > 0 ? DESCRIPTION_TOP + lines * DESCRIPTION_LINE + 0.016 : 0.25);
}
export const HEADING_HEIGHT = 0.07;
export const FOOTER_HEIGHT = 0.10;
const FOOTER_GAP = 0.05;

function cleanName(value, index) {
 const name = typeof value === 'string' ? value.replace(/\s+/g, ' ').trim() : '';
 return name || `Scene ${index + 1}`;
}

/** The page that shows this scene: where the visitor came from, else the starting scene, else the first. */
export function pageOf(sceneIds, ...preferred) {
 for (const id of preferred) {
  const at = sceneIds.indexOf(id);
  if (at >= 0) return Math.floor(at / PAGE_SIZE);
 }
 return 0;
}

/**
 * input: { scenes:[{id,name}], page, startSceneId, leftSceneId, visited }
 * Returns the layout of the home panel: its height, the cards on the page shown with their
 * rectangles, whether there is a heading row and a pager, and what the pager says.
 */
export function homeModel(input = {}) {
 const scenes = Array.isArray(input.scenes) ? input.scenes : [];
 const total = scenes.length;
 const pageCount = Math.max(1, Math.ceil(total / PAGE_SIZE));
 const page = Math.min(pageCount - 1, Math.max(0, Number.isInteger(input.page) ? input.page : 0));
 const shown = scenes.slice(page * PAGE_SIZE, page * PAGE_SIZE + PAGE_SIZE);
 const layout = total <= 1 ? 'single' : shown.length <= COLUMNS ? 'row' : 'grid';
 const header = headerBottom(Math.min(DESCRIPTION_MAX_LINES, Math.max(0, Math.floor(input.descriptionLines ?? 0))));
 const GRID_TOP = header + HEADING_HEIGHT + 0.02;
 const heading = total > 1;
 const pager = total > PAGE_SIZE;
 const cards = [];
 let bottom;
 if (layout === 'single') {
  const top = header + 0.02;
  if (shown.length) cards.push({ x: (HOME_WIDTH - HERO.width) / 2, y: top, w: HERO.width, h: HERO.imageHeight + HERO.strip, imageHeight: HERO.imageHeight, hero: true });
  bottom = top + HERO.imageHeight + HERO.strip;
 } else {
  const rows = shown.length > COLUMNS ? 2 : 1;
  for (let i = 0; i < shown.length; i++) {
   const row = Math.floor(i / COLUMNS), inRow = row === 0 ? Math.min(COLUMNS, shown.length) : shown.length - COLUMNS;
   const rowWidth = inRow * CARD.width + (inRow - 1) * CARD.gap, column = i - row * COLUMNS;
   cards.push({ x: (HOME_WIDTH - rowWidth) / 2 + column * (CARD.width + CARD.gap), y: GRID_TOP + row * (CARD.height + CARD.rowGap), w: CARD.width, h: CARD.height, imageHeight: CARD.imageHeight, hero: false });
  }
  bottom = GRID_TOP + rows * CARD.height + (rows - 1) * CARD.rowGap;
 }
 const height = round(bottom + FOOTER_GAP + FOOTER_HEIGHT + HOME_PAD);
 const start = input.startSceneId, left = input.leftSceneId;
 cards.forEach((card, i) => {
  const scene = scenes[page * PAGE_SIZE + i], index = page * PAGE_SIZE + i;
  card.sceneId = scene.id;
  card.index = index;
  card.number = index + 1;
  card.name = cleanName(scene.name, index);
  card.here = left !== undefined && left === scene.id;
  card.tag = card.here ? 'You were here' : scene.id === start && !input.visited ? 'Start here' : '';
  for (const key of ['x', 'y', 'w', 'h', 'imageHeight']) card[key] = round(card[key]);
 });
 return {
  layout, total, page, pageCount, cards, heading, pager, height, headerBottom: header,
  headingText: heading ? { left: 'Choose a scene', right: `${total} scenes` } : null,
  pagerText: pager ? `${page + 1} / ${pageCount}` : '',
  canPrevious: page > 0, canNext: page < pageCount - 1,
  footerTop: round(height - HOME_PAD - FOOTER_HEIGHT)
 };
}

/**
 * Wrap text into lines no wider than `maxWidth` (`measure` gives the width of a string), breaking at words.
 * Nothing is dropped: new lines count as spaces and a word wider than a line is broken, not cut off.
 */
export function wrapLines(text, measure, maxWidth) {
 const words = String(text ?? '').replace(/\s+/g, ' ').trim().split(' ').filter(Boolean);
 const tokens = [];
 for (const word of words) {
  let rest = word;
  while (measure(rest) > maxWidth && rest.length > 1) {
   let n = rest.length - 1;
   while (n > 1 && measure(rest.slice(0, n)) > maxWidth) n--;
   tokens.push(rest.slice(0, n));
   rest = rest.slice(n);
  }
  tokens.push(rest);
 }
 const lines = [];
 let line = '';
 for (const token of tokens) {
  const next = line ? line + ' ' + token : token;
  if (line && measure(next) > maxWidth) { lines.push(line); line = token; } else line = next;
 }
 if (line) lines.push(line);
 return lines;
}

/**
 * The description as it is shown: all of it at `width` when it fits in DESCRIPTION_MAX_LINES lines, else all of it in a
 * scrolling window of that many lines, narrower (`scrollWidth`) to leave room for the scroll bar and the Back and More buttons.
 */
export function describe(text, measure, width, scrollWidth) {
 const whole = wrapLines(text, measure, width);
 if (whole.length <= DESCRIPTION_MAX_LINES) return { lines: whole, scrolls: false, width };
 return { lines: wrapLines(text, measure, scrollWidth), scrolls: true, width: scrollWidth };
}

/** The furthest a window of `visible` lines can be scrolled over `total` lines, in lines. */
export function maxScroll(total, visible = DESCRIPTION_MAX_LINES) { return Math.max(0, total - visible); }
export function clampScroll(scroll, total, visible = DESCRIPTION_MAX_LINES) { return Math.min(maxScroll(total, visible), Math.max(0, Number.isFinite(scroll) ? scroll : 0)); }
/** The scroll bar's thumb as fractions of its track: where it starts and how long it is. */
export function scrollThumb(scroll, total, visible = DESCRIPTION_MAX_LINES) {
 if (total <= visible) return { start: 0, size: 1 };
 const size = Math.max(0.12, visible / total), room = 1 - size;
 return { start: round(room * clampScroll(scroll, total, visible) / (total - visible)), size: round(size) };
}

function round(value) { return Math.round(value * 10000) / 10000; }

/** The first line of the footer text and the studio credit, as the 2D page's footer says them. */
export function creditLine(brand) {
 const first = (brand?.footer || '').split(/\r?\n/).map(line => line.trim()).find(Boolean) || '';
 return { footer: first, studio: !!brand?.showStudioCredit };
}