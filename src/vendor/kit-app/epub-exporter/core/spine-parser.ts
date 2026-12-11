// vendored from obsidian-kit@0.149.0, src/apps/epub-exporter/core/spine-parser.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
import { parseLinkTarget } from "../../../kit/link-target";
import { compareCodePoints, compareOrderedNames } from "../../../kit/name-order";

export interface SpineEntry {
  target: string; // link target inside ![[ ]], without alias/heading
}

// A chapter is a line whose *entire* trimmed content is a single embed.
const TOP_LEVEL_EMBED = /^!\[\[([^\]]+)\]\]$/;

// The single definition of "this line is a chapter", shared with spine-reorder.ts.
// Two divergent copies would let the sidebar, the export and the reordering
// disagree about which lines are chapters — a correctness hazard, not a style one.
// Returns the link target, or null when the line is not a chapter line.
export function matchEmbedLine(rawLine: string): string | null {
  const m = rawLine.trim().match(TOP_LEVEL_EMBED);
  if (!m) return null;
  const target = parseLinkTarget(rawLine.trim())?.path ?? "";
  return target || null;
}

export function parseEmbedSpine(body: string): SpineEntry[] {
  const entries: SpineEntry[] = [];
  for (const rawLine of body.split(/\r?\n/)) {
    const target = matchEmbedLine(rawLine);
    if (target) entries.push({ target });
  }
  return entries;
}

// Folder mode: natural (numeric-aware) filename sort = chapter order. By code point, so the order is the same on every device.
export function sortFolderChapters(filenames: string[]): string[] {
  const rule = (title: string) => ({ key: [], title, hidden: false });
  return [...filenames].sort((a, b) => compareOrderedNames(rule(a), rule(b)) || compareCodePoints(a, b));
}
