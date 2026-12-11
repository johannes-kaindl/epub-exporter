// vendored from obsidian-kit@0.149.0, src/apps/epub-exporter/obsidian/mermaid-png.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
// A Mermaid source as a PNG for the book: e-readers draw no Mermaid, and the diagram as code says nothing to a reader.
// Drawn by the kit (`renderMermaidSvg`, checked SVG) and rasterized (`rasterizeSvg`); `null` keeps the block as code.
import { renderMermaidSvg } from "../../../kit-obsidian/mermaid-svg";
import { rasterizeSvg } from "../../../kit-obsidian/rasterize-svg";
import { binaryToDataUrl } from "../../../kit/data-url";

/** Twice the size of the drawing, so that it stays sharp on a dense screen; never wider than this. */
const MAX_WIDTH_PX = 2400;

export async function mermaidPng(source: string): Promise<string | null> {
  const drawn = await renderMermaidSvg(source);
  if (!drawn.ok) return null;
  const viewBoxWidth = Number(/viewBox="\s*\S+\s+\S+\s+([\d.]+)/.exec(drawn.svg)?.[1]);
  // The diagram wears the colours of the app's theme; the picture gets the matching ground, a reader's page may be either.
  const background = activeDocument.body.classList.contains("theme-dark") ? "#1e1e1e" : "#ffffff";
  const width = viewBoxWidth > 0 ? Math.min(Math.round(viewBoxWidth * 2), MAX_WIDTH_PX) : undefined;
  const image = await rasterizeSvg(drawn.svg, { background, ...(width === undefined ? {} : { width }) });
  return image.ok ? binaryToDataUrl(image.bytes, "png") : null;
}
