# SOG versions and the splat model

What Studio reads from PlayCanvas SOG files, what each version stores, and how
`model` changes drawing. Written for issue #39 (a streamed SOG downloaded from
superspl.at in December 2026: `lod-meta.json` version 1 with
`"model": "antialiased"`, chunks `"version": 3` written by splat-transform
3.13.0).

## Sources

- PlayCanvas format specification, read from GitHub
  (`playcanvas/developer-site`, branch `main`):
  `docs/user-manual/gaussian-splatting/formats/sog.md` (version 3),
  `formats/sog-v2.md` (version 2), `formats/streamed-sog.md` (manifest
  version 1) and `building/anti-aliasing.md`.
- `@playcanvas/splat-transform` 3.13.1 (Studio's dev dependency), its
  TypeScript sources as shipped in `dist/index.mjs.map`:
  `src/lib/readers/read-sog.ts`, `src/lib/writers/write-sog.ts`,
  `src/lib/readers/read-lod.ts`, `src/lib/writers/write-lod.ts`,
  `src/lib/splat-model.ts`, `src/lib/utils/quat-expmap.ts`,
  `src/lib/utils/opacity.ts`, and its `README.md`.
- `@playcanvas/splat-transform` 3.10.3 (the version Studio's bundled converter
  pins in `scripts/bundle-sogs.mjs`), `src/lib/writers/write-sog.ts`.
- `playcanvas` 2.24.3 engine (dev dependency), `build/playcanvas/src`:
  `framework/parsers/sog-bundle.js`, `scene/gsplat-unified/gsplat-octree.resource.js`,
  `scene/gsplat-unified/gsplat-manager.js`, `scene/gsplat-unified/gsplat-params.js`,
  `scene/shader-lib/wgsl/chunks/gsplat/vert/gsplatCorner.js`,
  `vert/gsplatHelpers.js`, `vert/gsplat.js`, `vert/gsplatCommon.js` and
  `frag/gsplat.js` (the GLSL chunks are the same).

## Versions

**Version 1 ("SOGS")** has no `version` field. Every channel is quantized
between per-channel `mins`/`maxs`; quaternions are smallest-three with the
dropped component's index in alpha (252 to 255); opacity is a logit between
the `sh0` ranges; `shN` labels are 16-bit.

**Version 2** replaces the ranges with 256-entry codebooks (`scales`, `sh0`,
`shN`; `codebook[0]` may be `null`, extrapolated by readers). It keeps
smallest-three quaternions (26 bits), stores opacity as `sh0.a / 255` (at most
1), SH of 1 to 3 bands (`shN.bands`, omitted by early writers) in a palette of
up to 65,536 entries (`shN.count`) addressed by 16-bit labels (`R | G << 8`).
A version 2 file may already carry `model` (splat-transform 3.2 and later
write it; the 3.10.3 converter Studio ships writes version 2 and copies a
PLY's training tag into it).

**Version 3** (splat-transform 3.13's default; `--sog-version 2` writes the
old one) keeps positions, scales, DC colour, the codebooks, the palette
layout (64 entries per row, one texel per coefficient) and bundling, and
changes:

| Area | Version 2 | Version 3 |
|---|---|---|
| Rotation | `quats.webp` smallest-three, alpha 252 + index | `quats.webp` RGB: exponential map `p = (b - 128) / 127` per axis, half angle `(pi / 2) |p|`, `q = (cos, p sin / |p|)`; alpha 255 and unused |
| Opacity | `sh0.a / 255`, at most 1 | `(sh0.a / 204)^2`, up to 1.5625; `meta.opacity.max` (in (1, 1.5625]) present exactly when some splat exceeds 1 |
| SH bands | 1 to 3 | 1 to 4 (`shN.bands` required; 4 bands: 24 coefficients, centroid image 1536 wide) |
| SH palette | up to 65,536 entries, labels `R | G << 8` | up to 2^24 entries (writers keep to 262,144), labels `R | G << 8 | B << 16` |
| Blind data | none | optional `blind`: textures `blind_<i>.webp`, each with up to four little-endian `fields` (`u8 u16 u24 u32 f16 f32 unorm8 unorm16`, optional `range`) of application data; renderers do not interpret it |
| Extras, comments | none | optional `extras` (any JSON) and `comments` (strings); informational only |

The texture sizes (`width = ceil(sqrt(count) / 4) * 4`), the `count` field,
`means` (two 16-bit halves of log-transformed positions between `mins` and
`maxs`) and `asset.generator` are as in version 2. The streamed manifest
(`lod-meta.json`) is still version 1 and may point at chunks of version 2 or 3;
splat-transform 3.13 writes `extras`/`comments` in it only for version 3 chunks.

## `model`

`model` says how the scene was trained, and so how it must be drawn. Values:
absent (ordinary 3D gaussians; splat-transform also reads `"default"`, which
it never writes), `"antialiased"` and `"2dgs"`. A manifest's `model` applies
to every chunk it streams, in preference to the chunks' own.
splat-transform reads an unknown value as `default` with a warning; Studio
refuses it, because it cannot know what drawing it needs.

### What `model` asks of a renderer

- **Ordinary**: the projected 2D covariance gains 0.3 px² on its diagonal
  (the dilation of 3DGS training) and opacity is unchanged. PlayCanvas:
  `GSPLAT_LOWPASS = 1.2` in its half-pixel units (4 x 0.3 px²), no
  `aaFactor`.
- **`antialiased`** (Mip-Splatting's 2D filter, Postshot's default, Brush's
  `mip` mode): add the trainer's filter instead, 0.1 px² by default
  (`antiAliasFilterSize = 0.1`, `lowpass = 4 * antiAliasFilterSize`), and
  multiply opacity by `sqrt(det Σ / det(Σ + filter))` before the over-unity
  profile, so a small splat keeps the unfiltered mass. Drawn the ordinary way
  such a scene is too bright and glittery at a distance; ordinary scenes drawn
  this way are too faint (`anti-aliasing.md`). The engine sets
  `resource.antiAlias` from `meta.model` (`sog-bundle.js`) or the manifest
  (`gsplat-octree.resource.js`) and draws each splat with its own setting.
- **`2dgs`**: surfels whose third scale is zero. The engine has a 2DGS corner
  path (`GSPLAT_2DGS`, `gsplat-params.js` `twoDimensional`) but does not turn it
  on from `model`; by default it draws them as flat 3D gaussians with the
  ordinary dilation.

### Opacity above 1

Version 3 stores the mass a decimator merged into one splat as opacity up to
1.5625. PlayCanvas draws it with an opaque core whose radius is solved to keep
the footprint and draw exactly that mass (`gsplatPlateauCore`). The format
says a renderer without that profile must clamp opacity to 1.

## What Studio does

- `shared/sog-metadata.mjs` accepts versions 1, 2 and 3 by their own rules,
  checks `model` (refusing values it does not know with a sentence that names
  them), `opacity`, 4-band SH, the palette size and `blind`, and lists blind
  textures with the files that belong to the SOG so imports and exports keep
  them. `inspectSogLod` checks and returns the manifest's `model`.
- Radix decodes version 3 (`src/rendering/radix/sog/sog.ts` on the CPU,
  `gpuDecode.ts` on the GPU): exponential-map rotations, the square-root
  opacity byte, third label byte and four bands. A palette past 65,536
  entries gets 32-bit labels (Radix's own are 16-bit; a two-line patch in the
  vendored `GpuShReader` takes the label bundle as an option), so it draws
  as written; files with smaller palettes keep 16-bit labels and their
  memory. The palette itself lives in Radix's 2D array textures, which hold
  it at any size the format allows; the limit left is the centroid image,
  64 entries per row, which past 262,144 entries (4,096 rows) is taller than
  every WebGL2 device loads. Such palettes, which splat-transform never
  writes and the format asks writers to avoid, are refused with a sentence.
- Every SOG object carries the screen-space filter of its scene
  (`sog/screen-filter.ts`, applied in `sog/sh.ts` `sogObject`): ordinary and `2dgs` scenes 0.3 px² with no
  opacity change (Radix `preBlurAmount`), `antialiased` scenes 0.1 px² with
  the compensation (Radix `blurAmount`). A streamed scene uses its manifest's
  model, else each chunk's. Before this change every scene was drawn with
  0.3 px² *and* the compensation, which is neither model.
- Not drawn as PlayCanvas does:
  - Opacity above 1 is clamped to 1 (Radix has no opaque-core profile; its
    own meaning for opacity above 1 is a different LoD inflation, and the
    profile would change every projection method and the fragment stage of
    the vendored renderer). Measured on the version 3 test fixture (uniform
    decimation by splat-transform 3.13.1): the finest level loses nothing;
    the half level has 88% of its splats above 1 (mean 1.30) and draws 21%
    less total opacity than PlayCanvas; the quarter level 97% (mean 1.53),
    34% less. Coarse levels, which are only drawn far away, look thinner and
    more see-through where their splats do not overlap.
  - 2DGS surfels are drawn as flat gaussians (as the PlayCanvas engine does by
    default), not with a ray-surfel intersection.
  - The 0.1 px² filter size is fixed: files do not record it, and a scene
    trained with gsplat's 0.3 px² anti-aliased mode draws slightly sharper
    than trained (PlayCanvas has the same default).
  - Blind data, `extras` and `comments` are kept with the files but not used.
- Studio's bundled converter (splat-transform 3.10.3) writes version 2, with
  `model` when the source PLY records anti-aliased training.

## Downloaded zips

A scene downloaded as a `.zip` (superspl.at hands out streamed SOGs this way)
can be chosen wherever a SOG folder can (`desktop/sogs-zip.cjs`). Studio looks
for `lod-meta.json`, else `meta.json`, else one `.sog`, at the top of the zip
or one folder down, and refuses a zip with none, or with two of the same kind,
in a sentence. It extracts that folder (classic or ZIP64 archives) into
`assets/sogs/<id>/` of the project, refusing traversal, absolute and drive
names, names that differ only in case, symbolic links, entries over 2 GB or
expanding more than 1000 times, more than 100,000 files or 64 GB, more than the
free space, and entries whose CRC does not match. The extracted entry then goes
through the same checks as a chosen folder. A `license.txt` beside the scene,
or at the top of the zip, is kept with it and named in the import log;
nothing reads it yet.
