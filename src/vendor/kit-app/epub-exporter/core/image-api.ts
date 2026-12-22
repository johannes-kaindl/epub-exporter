// vendored from obsidian-kit@0.161.1, src/apps/epub-exporter/core/image-api.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
/** What a book cover needs from the sizes of the image generator. The consumer contract itself is the kit's (`image-generation-api`, `readImageGenerationApi`). */
import type { ImageApiCapabilities } from "../../../kit/image-generation-api";

export interface CoverSize {
  width: number;
  height: number;
}

/**
 * Portrait sizes to offer when the backend accepts any (server mode).
 *
 * Book covers are portrait; offering squares first would make the common case
 * the extra click. These are SDXL-friendly dimensions, so a default server
 * setup produces them without an awkward resize.
 */
const PORTRAIT_DEFAULTS: readonly CoverSize[] = [
  { width: 832, height: 1216 },
  { width: 1024, height: 1536 },
];

/**
 * The sizes a cover may actually be produced in, according to the backend.
 *
 * This is the neighbour's Keine-Attrappen line applied to our own UI: sd-turbo
 * can only do 512x512, and a picker that lists 1024x1536 anyway is a control
 * that lies. `capabilities.sizes` is the authority; null means free choice.
 */
export function coverSizeOptions(caps: ImageApiCapabilities): readonly CoverSize[] {
  if (caps.sizes && caps.sizes.length > 0) return caps.sizes;
  if (caps.fixedSize) return [caps.fixedSize];
  return PORTRAIT_DEFAULTS;
}

/** The largest offered size — a cover is the one image in a book worth pixels. */
export function defaultCoverSize(caps: ImageApiCapabilities): CoverSize {
  const options = coverSizeOptions(caps);
  return options.reduce((best, s) => (s.width * s.height > best.width * best.height ? s : best));
}
