import type { SogModel } from "./sog.js";

// The screen-space filter a scene was trained with, which its drawing must
// repeat (PlayCanvas engine 2.24 gsplatCorner; specs/sog-format.md): a
// projected splat's 2D covariance gains 0.3 px² on its diagonal with its
// opacity unchanged, as standard 3DGS training does (also for 2DGS surfels,
// drawn as flat gaussians as PlayCanvas does by default), or, for a scene
// trained with Mip-Splatting's 2D filter ("antialiased"), 0.1 px² with its
// opacity scaled by sqrt(det Σ / det(Σ + filter)) so that it keeps the
// unfiltered splat's mass. Radix adds preBlurAmount unscaled and blurAmount
// with that scale.
export function screenFilter(model: SogModel | undefined): { preBlurAmount: number; blurAmount: number } {
  return model === "antialiased" ? { preBlurAmount: 0, blurAmount: 0.1 } : { preBlurAmount: 0.3, blurAmount: 0 };
}
