// Stereo previews for the VR home's scene cards (issue #21; specs/vr-home README section 6, plan T10).
// Pure: numbers in, numbers out. No Three, no DOM, no runtime. The Studio's capture (T12) and the
// headset's cards (T13) both use these, so the two agree on what a stereo preview is.
//
// What a stereo preview is: one side-by-side picture, the left eye's view in the left half, saved at
// STEREO_SIZE (each eye 640 × 360, 16:9) as a JPEG at quality 0.8, kept as a file in `media/` and named by
// `scene.stereoThumbnail`. The card's surface is the stereo window: the nearest thing in view sits on it
// (no disparity) and everything else is behind it.
//
// The depth is a visitor's own (README section 6, "How much depth"): the two cameras are one interpupillary
// distance apart (STEREO_IPD, 63 mm, in the visitor's metres: at VR scale `s` one of the visitor's metres is `1/s`
// world units, so the cameras are `0.063 / s` world units apart), so the card shows the
// starting view as the visitor's own eyes would see it from there, made smaller to fit the card. A card that
// shows a picture `hfov` wide in `cardAngle` magnifies angles by `m = cardAngle / (2·tan(hfov/2))` at its middle;
// sizes and disparities are both multiplied by `m`, so every object has the depth for its size that it has to
// a visitor standing at the starting view, on a card of any size. One comfort ceiling remains: the disparity
// at the farthest point is never more than `budget` of the picture's width.
//
// Conventions. Distances are metres from the camera along the rays. `hfov` is the horizontal field of view
// of one eye's picture, in radians (`horizontalFov` turns three's vertical `camera.fov` in degrees into it).
// Disparity is the right eye's position of a point minus the left eye's, as a fraction of one eye's
// picture width: positive is behind the window.

/** The saved side-by-side picture: both eyes together. Each eye is half as wide (640 × 360, 16:9). */
export const STEREO_SIZE = Object.freeze({width: 1280, height: 360});
/** JPEG quality of a saved preview. */
export const STEREO_QUALITY = 0.8;
/** The comfort ceiling: total disparity at the farthest point, as a fraction of the picture's width (the stereographers' one thirtieth). */
export const STEREO_BUDGET = 1 / 30;
/** The distance between a standard adult's eyes, in metres: the cameras' distance for a capture made in Studio. */
export const STEREO_IPD = 0.063;
/** The distance between the cameras is never more than this times the nearest distance. */
export const STEREO_MAX_RATIO = 0.2;
/** Width to height of a side-by-side picture that is accepted (the whole picture, both halves). */
export const SIDE_BY_SIDE_RATIO = Object.freeze({min: 2.6, max: 4});
/** The grid of rays cast through the view to measure its depth. */
export const STEREO_RAYS = Object.freeze({columns: 7, rows: 5});
/** Fewer hits than this: no stereo preview (a view of open sky). */
export const MIN_HITS = 6;
/** Fewer than this share of the rays hitting: `far` is infinity. */
export const FAR_HIT_SHARE = 3 / 4;

/** README section 9: the sentence a refused custom image gets (also F-wording in src/asset-text.ts; a test keeps them equal). */
export const SIDE_BY_SIDE_REFUSAL = 'This is not a side-by-side pair. Use one picture with the left eye’s view in its left half and the right eye’s view in its right half.';

/**
 * The `p`-th percentile (0 to 1) of `values`, with linear interpolation between the two nearest ranks
 * (the usual definition: rank `p × (n − 1)` of the sorted list). NaN for an empty list.
 * @param {readonly number[]} values
 * @param {number} p
 */
export function percentile(values, p) {
 const sorted = [...values].sort((a, b) => a - b);
 if (!sorted.length) return NaN;
 const rank = Math.min(1, Math.max(0, p)) * (sorted.length - 1);
 const low = Math.floor(rank), high = Math.ceil(rank);
 return sorted[low] + (sorted[high] - sorted[low]) * (rank - low);
}

/**
 * The depth of a view from the distances of the rays that hit something.
 * `near` is the 5th percentile of the hits, `far` the 95th; `far` is `Infinity` when fewer than three
 * quarters of the `rays` hit (the rest look at open sky). `null` when fewer than six hit: no stereo preview.
 * Distances that are not finite and positive count as misses.
 * @param {readonly number[]} distances the hit distances, one per ray that hit
 * @param {number} [rays] how many rays were cast (default 7 × 5)
 * @returns {{near:number, far:number} | null}
 */
export function depthRange(distances, rays = STEREO_RAYS.columns * STEREO_RAYS.rows) {
 const hits = (distances || []).filter(d => Number.isFinite(d) && d > 0);
 if (hits.length < MIN_HITS) return null;
 const near = percentile(hits, 0.05);
 const far = hits.length < FAR_HIT_SHARE * rays ? Infinity : percentile(hits, 0.95);
 return {near, far};
}

/**
 * The world units in one of the visitor's metres at an effective VR scale (`vrWorldScale(scene, view)`): `1 / scale`.
 * NAVIGATION_SETTINGS.md: 2× makes the world feel twice as large, so the visitor's tracked movement and eye separation
 * occupy half as many world units. 1 when the scale is not a usable number.
 * @param {number} scale
 */
export function visitorMetre(scale) {
 return scale > 0 && Number.isFinite(scale) && Number.isFinite(1 / scale) ? 1 / scale : 1;
}

/**
 * Distance between the two cameras, in the scene's world units: one interpupillary distance (`ipd` metres, 63 mm
 * by default) times `unit`, the world units in one of the visitor's metres at that view. VR scale makes the world
 * feel larger, so a visitor's metre is fewer world units: `unit` is `1 / vrWorldScale(scene, view)` (`visitorMetre`;
 * VR scale 2.5 is 0.4 world units, VR scale 0.02, an aerial view shown small, is 50). Never more than the comfort
 * ceiling, the base that puts `far` at `budget` of the width with `near` on the window,
 * `(2·tan(hfov/2)·budget) / (1/near − 1/far)`, nor than `maxRatio × near`.
 * The ceiling binds only for views whose nearest thing is close (with open sky behind, nearer than
 * `ipd·unit / (2·tan(hfov/2)·budget)`, 1.13 m for a view 79° wide at VR scale 1). 0 when `near` or `hfov` is not usable.
 * @param {{near:number, far:number, hfov:number, ipd?:number, unit?:number, budget?:number, maxRatio?:number}} options
 */
export function stereoBase({near, far, hfov, ipd = STEREO_IPD, unit = 1, budget = STEREO_BUDGET, maxRatio = STEREO_MAX_RATIO}) {
 if (!(near > 0) || !Number.isFinite(near) || !(hfov > 0) || !(hfov < Math.PI)) return 0;
 const eyes = ipd > 0 && unit > 0 && Number.isFinite(ipd * unit) ? ipd * unit : STEREO_IPD;
 const cap = Math.min(eyes, maxRatio * near);
 const spread = 1 / near - (far > 0 ? 1 / far : 0);
 if (!(spread > 0)) return cap;
 return Math.min(cap, (2 * Math.tan(hfov / 2) * budget) / spread);
}

/**
 * How much a card magnifies angles at its middle: a picture `hfov` wide shown `cardAngle` wide (both radians).
 * `cardAngle / (2·tan(hfov/2))`: one radian of the scene at the middle of the picture is this many on the card.
 * @param {number} cardAngle
 * @param {number} hfov
 */
export function cardMagnification(cardAngle, hfov) {
 if (!(cardAngle > 0) || !(hfov > 0) || !(hfov < Math.PI)) return 0;
 return cardAngle / (2 * Math.tan(hfov / 2));
}

/**
 * The angle (radians) between what the two eyes see of a point at depth `z` on a card `cardAngle` wide, relative
 * to the window (the point at `near`): `disparity × cardAngle`. With the base of one interpupillary distance this
 * is `cardMagnification × ipd·unit·(1/near − 1/z)`, the visitor's own disparity at the starting view times the
 * card's magnification (`eyeDisparity`).
 * @param {number} z
 * @param {{base:number, near:number, hfov:number, cardAngle:number}} options
 */
export function cardDisparity(z, {base, near, hfov, cardAngle}) {
 return disparity(z, {base, near, hfov}) * cardAngle;
}

/**
 * The angle (radians) between what a visitor's eyes, `ipd` metres apart, see of a point at depth `z` (world units,
 * `unit` of them to the visitor's metre) relative to a point at `near`, looking straight ahead: `ipd·unit·(1/near − 1/z)`.
 * @param {number} z
 * @param {{near:number, ipd?:number, unit?:number}} options
 */
export function eyeDisparity(z, {near, ipd = STEREO_IPD, unit = 1}) {
 const inverse = z === Infinity ? 0 : 1 / z;
 return ipd * unit * (1 / near - inverse);
}

/**
 * Pixels by which each eye's picture is shifted sideways so that a point at `near` straight ahead has no
 * disparity: `width × base / (4 · near · tan(hfov/2))`, with `width` one eye's picture width. Seen from
 * the left camera (moved left by base/2) that point sits this many pixels right of the centre, and from the
 * right camera as many left of it. With three's `camera.setViewOffset(width, height, x, 0, width, height)`
 * that is `x = +shift` for the left eye and `x = −shift` for the right eye.
 * @param {{base:number, near:number, hfov:number, width:number}} options
 */
export function eyeShift({base, near, hfov, width}) {
 if (!(near > 0) || !(hfov > 0) || !(hfov < Math.PI)) return 0;
 return (width * base) / (4 * near * Math.tan(hfov / 2));
}

/**
 * The disparity of a point at depth `z` after the shift, as a fraction of one eye's picture width:
 * `base / (2·tan(hfov/2)) · (1/near − 1/z)`. 0 at `near`, at most `budget` at `far`; negative in front of the
 * window.
 * @param {number} z metres
 * @param {{base:number, near:number, hfov:number}} options
 */
export function disparity(z, {base, near, hfov}) {
 if (!(near > 0) || !(hfov > 0) || !(hfov < Math.PI)) return 0;
 const inverse = z === Infinity ? 0 : 1 / z;
 return (base / (2 * Math.tan(hfov / 2))) * (1 / near - inverse);
}

/**
 * The horizontal field of view in radians of a picture `aspect` wide to 1 high, from three's vertical
 * `camera.fov` in degrees. For one eye of a stereo preview `aspect` is 16 / 9.
 * @param {number} vfovDegrees
 * @param {number} [aspect]
 */
export function horizontalFov(vfovDegrees, aspect = 16 / 9) {
 return 2 * Math.atan(Math.tan((vfovDegrees * Math.PI) / 360) * aspect);
}

/**
 * Where the depth rays go: `columns × rows` points in normalised device coordinates (−1 to 1, y up), each
 * at the centre of its cell, row by row from the top left. For `raycaster.setFromCamera`.
 * @param {number} [columns]
 * @param {number} [rows]
 * @returns {[number, number][]}
 */
export function rayGrid(columns = STEREO_RAYS.columns, rows = STEREO_RAYS.rows) {
 const points = [];
 for (let row = 0; row < rows; row++) for (let column = 0; column < columns; column++) points.push([((column + 0.5) / columns) * 2 - 1, 1 - ((row + 0.5) / rows) * 2]);
 return points;
}

/**
 * Whether a picture `width` × `height` can be a side-by-side pair: the whole is between 2.6 and 4 times
 * as wide as it is high. The headset uses this on a downloaded preview; the Studio on a chosen image.
 * @param {number} width
 * @param {number} height
 */
export function isSideBySide(width, height) {
 if (!(width > 0) || !(height > 0) || !Number.isFinite(width) || !Number.isFinite(height)) return false;
 const ratio = width / height;
 return ratio >= SIDE_BY_SIDE_RATIO.min && ratio <= SIDE_BY_SIDE_RATIO.max;
}

/**
 * `''` when a chosen image is a side-by-side pair, else the sentence that refuses it (README section 9).
 * @param {number} width
 * @param {number} height
 */
export function sideBySideIssue(width, height) {
 return isSideBySide(width, height) ? '' : SIDE_BY_SIDE_REFUSAL;
}

/**
 * The two source rectangles of a side-by-side picture, left eye first: each the largest 16:9 rectangle
 * about the middle of its half, in whole pixels. Draw each into its half of STEREO_SIZE.
 * @param {number} width the whole picture's width
 * @param {number} height
 * @returns {[{x:number,y:number,width:number,height:number}, {x:number,y:number,width:number,height:number}]}
 */
export function eyeCrops(width, height) {
 const half = Math.floor(width / 2);
 const aspect = STEREO_SIZE.width / 2 / STEREO_SIZE.height;
 let w = half, h = Math.round(half / aspect);
 if (h > height) { h = height; w = Math.round(height * aspect); }
 const y = Math.floor((height - h) / 2), inset = Math.floor((half - w) / 2);
 return [{x: inset, y, width: w, height: h}, {x: width - half + inset, y, width: w, height: h}];
}

/**
 * The project file a saved preview gets (plan T12, `asset:preview-save`): `media/stereo-capture-eyes-<id>.jpg` when
 * Studio captured it from the view, `media/stereo-<id>.jpg` when the author chose the picture. The name is how the
 * inspector tells "Captured from the starting view." from "Custom image.", how a new capture knows it may replace
 * the one before (a custom picture stays until Refresh starting screenshot), and how Studio knows a capture was
 * made with the base of one interpupillary distance (`-eyes-`): one captured before (`stereo-capture-<id>.jpg`,
 * whose base was fitted to the view and gave far scenes several times a visitor's depth) is captured again.
 * @param {boolean} captured
 * @param {string} id a fresh unique id (a UUID)
 */
export function previewReference(captured, id) {
 return `media/stereo-${captured ? 'capture-eyes-' : ''}${id}.jpg`;
}
/** Whether a stereo preview reference names a picture Studio captured (see `previewReference`), of either kind. */
export function isCapturedPreview(ref) {
 return /(?:^|\/)stereo-capture-[0-9a-z-]+\.jpg$/i.test(String(ref || ''));
}
/** Whether a captured preview was made before the base of one interpupillary distance, and is to be captured again. */
export function isOutdatedCapture(ref) {
 return isCapturedPreview(ref) && !/(?:^|\/)stereo-capture-eyes-[0-9a-z-]+\.jpg$/i.test(String(ref || ''));
}
